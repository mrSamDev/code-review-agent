import { createHash } from "node:crypto";
import type { Db } from "@/db/client";
import { createChildLogger } from "@/observability/logger";
import { findingsPostedTotal } from "@/observability/metrics";
import { emitEvent } from "@/observability/runtime-events";
import type { PlatformClient } from "@/platform/types";
import * as findingsQuery from "@/query/findings";
import { formatCommentBody } from "@/review/comment-formatter";
import type { ReviewComment } from "@/review/parse-response";
import type { ChunkReviewResult } from "@/review/reviewer";
import { buildSummaryComment } from "@/review/summary";
import { attempt } from "@/utils/result";
import type { SemaphoreContract } from "@/utils/semaphore";

const logger = createChildLogger({ component: "review" });

export function aggregateResults(results: ChunkReviewResult[]): {
  comments: ReviewComment[];
  chunkErrors: number;
} {
  const comments: ReviewComment[] = [];
  let chunkErrors = 0;

  for (const result of results) {
    if (result.ok) {
      comments.push(...result.data.comments);
    } else {
      chunkErrors++;
    }
  }

  return { comments, chunkErrors };
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("abort")
  );
}

function buildCommentDedupKey(filePath: string, lineNumber: number, rawContent: string): string {
  const normalizedPath = filePath.replace(/^[ab]\//, "");
  return `${normalizedPath}:${lineNumber}:${rawContent}`;
}

export interface PostCommentsResult {
  posted: number;
  failed: number;
  total: number;
}

function buildFindingRows(
  comments: ReviewComment[],
  repo: string,
  prId: number,
  commitHash: string,
  authorId: string | number | undefined,
  memoryStrategy: string | null
) {
  return comments.map((comment) => ({
    repo,
    prId: String(prId),
    commitSha: commitHash,
    filePath: comment.filePath,
    lineRangeStart: comment.lineNumber,
    lineRangeEnd: comment.lineNumber,
    category: comment.patternType,
    severity: comment.severity,
    message: comment.comment,
    messageHash: createHash("sha256").update(comment.comment).digest("hex"),
    authorId,
    memoryStrategy,
  }));
}

async function fetchExistingKeys(platform: PlatformClient, repo: string, prId: number): Promise<Map<string, string>> {
  const [listError, existingComments] = await attempt(() => platform.listComments(repo, prId));
  if (listError) {
    logger.warn({ err: listError }, "Failed to list existing comments for dedup; posting without dedup");
    return new Map();
  }

  const existingKeys = new Map<string, string>();
  for (const c of existingComments ?? []) {
    if (c.inline?.path != null && c.inline.to != null && c.content?.raw != null) {
      const key = buildCommentDedupKey(c.inline.path, c.inline.to, c.content.raw);
      existingKeys.set(key, String(c.id));
    }
  }
  return existingKeys;
}

async function postSingleComment(
  platform: PlatformClient,
  comment: ReviewComment,
  findingId: string,
  repo: string,
  prId: number,
  commitHash: string,
  existingKeys: Map<string, string>,
  resolvedIds: Set<string>,
  db: Db
): Promise<string> {
  if (!findingId) {
    throw new Error("Finding not inserted");
  }

  const content = formatCommentBody(comment);
  const dedupKey = buildCommentDedupKey(comment.filePath, comment.lineNumber, content);
  const existingId = existingKeys.get(dedupKey);

  if (existingId) {
    await findingsQuery.updateFindingStatus(db, findingId, "posted", existingId);
    resolvedIds.add(findingId);
    return existingId;
  }

  const [error, platformComment] = await attempt(() =>
    platform.createInlineComment(
      repo,
      prId,
      { path: comment.filePath, line: comment.lineNumber, commitSha: commitHash },
      content
    )
  );

  if (error) {
    if (!isTimeoutError(error)) {
      await findingsQuery.updateFindingStatus(db, findingId, "failed");
      resolvedIds.add(findingId);
    }
    throw error;
  }

  const platformCommentId =
    platformComment && typeof platformComment === "object" && platformComment !== null && "id" in platformComment
      ? String((platformComment as Record<string, unknown>).id)
      : null;

  if (!platformCommentId) {
    await findingsQuery.updateFindingStatus(db, findingId, "failed");
    resolvedIds.add(findingId);
    throw new Error("Platform returned no comment ID");
  }

  await findingsQuery.updateFindingStatus(db, findingId, "posted", platformCommentId);
  resolvedIds.add(findingId);
  return platformCommentId;
}

function countPostResults(results: PromiseSettledResult<string>[]): { posted: number; failed: number; commentIds: string[] } {
  let posted = 0;
  let failed = 0;
  const commentIds: string[] = [];

  for (const result of results) {
    if (result.status === "fulfilled" && result.value) {
      posted++;
      commentIds.push(result.value);
    } else {
      failed++;
    }
  }

  return { posted, failed, commentIds };
}

async function markUnresolvedAsFailed(
  inserted: Awaited<ReturnType<typeof findingsQuery.insertFindings>>,
  resolvedIds: Set<string>,
  db: Db
): Promise<void> {
  const unresolved = inserted.filter((r) => r.id && !resolvedIds.has(r.id));
  if (unresolved.length > 0) {
    await Promise.allSettled(
      unresolved.map((r) => findingsQuery.updateFindingStatus(db, r.id, "failed"))
    );
  }
}

export async function postComments(
  platform: PlatformClient,
  comments: ReviewComment[],
  repo: string,
  prId: number,
  commitHash: string,
  authorId: string | number | undefined,
  memoryStrategy: string | null,
  db: Db,
  semaphore: SemaphoreContract
): Promise<PostCommentsResult> {
  if (comments.length === 0) return { posted: 0, failed: 0, total: 0 };

  const findingRows = buildFindingRows(comments, repo, prId, commitHash, authorId, memoryStrategy);
  const inserted = await findingsQuery.insertFindings(db, findingRows);
  const resolvedIds = new Set<string>();
  const existingKeys = await fetchExistingKeys(platform, repo, prId);

  let results: PromiseSettledResult<string>[];
  try {
    results = await Promise.allSettled(
      comments.map((comment, i) =>
        semaphore.with(() =>
          postSingleComment(
            platform,
            comment,
            inserted[i]?.id ?? "",
            repo,
            prId,
            commitHash,
            existingKeys,
            resolvedIds,
            db
          )
        )
      )
    );

    const { posted, failed, commentIds } = countPostResults(results);
    const total = comments.length;

    if (posted === 0 && total > 0) {
      throw new Error("All comment posts failed");
    }

    if (posted < total) {
      logger.warn({ posted, failed, total }, "Partial comment post failure");
    }

    findingsPostedTotal.inc({ category: "review", severity: "info" }, posted);
    if (posted > 0) {
      emitEvent({
        type: "comment_posted",
        metadata: { commentIds, findingsCount: posted },
      });
    }

    return { posted, failed, total };
  } finally {
    await markUnresolvedAsFailed(inserted, resolvedIds, db);
  }
}

export async function postSummary(
  platform: PlatformClient,
  filteredComments: ReviewComment[],
  totalFound: number,
  totalFiles: number,
  repo: string,
  prId: number
): Promise<void> {
  const body = buildSummaryComment(filteredComments, totalFound, totalFiles);
  const [error] = await attempt(() => platform.createComment(repo, prId, body));
  if (error) {
    logger.warn({ repo: repo, prId: prId, error: error.message }, "Failed to post summary comment");
  }
}
