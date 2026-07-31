import type { Db } from "@/db/client";
import { createChildLogger } from "@/observability/logger";
import type { PlatformClient } from "@/platform/types";
import * as reviewsQuery from "@/query/reviews";
import { attempt } from "@/utils/result";

const logger = createChildLogger({ component: "review" });

interface UpsertJobInput {
  repo: string;
  prId: number;
  commitHash: string;
  memoryEnabled: boolean;
}

export async function upsertReviewJob(input: UpsertJobInput, db: Db): Promise<string | undefined> {
  const existing = await reviewsQuery.getReviewJobByRepoPrCommit(
    db,
    input.repo,
    String(input.prId),
    input.commitHash
  );

  if (existing.length > 0) {
    await reviewsQuery.updateReviewJob(db, existing[0].id, {
      status: "running",
      commitSha: input.commitHash,
      memoryEnabled: input.memoryEnabled,
      startedAt: new Date(),
      errorMessage: null,
    });
    return existing[0].id;
  }

  const inserted = await reviewsQuery.insertReviewJob(db, {
    repo: input.repo,
    prId: String(input.prId),
    commitSha: input.commitHash,
    status: "running",
    memoryEnabled: input.memoryEnabled,
    startedAt: new Date(),
  });

  return inserted.id;
}

export async function finalizeJob(
  jobId: string | undefined,
  status: "done" | "failed",
  findingsCount: number,
  errorMessage: string | undefined,
  db: Db
): Promise<void> {
  if (!jobId) return;

  await reviewsQuery.updateReviewJob(db, jobId, {
    status,
    findingsCount,
    errorMessage: errorMessage ?? null,
    completedAt: new Date(),
  });
}

export async function updateReviewStatus(
  platform: PlatformClient,
  repo: string,
  commitHash: string,
  hasErrors: boolean,
  findingsCount: number,
  prId: number
): Promise<void> {
  await platform.updatePRStatus(repo, commitHash, {
    state: hasErrors ? "FAILED" : "SUCCESSFUL",
    key: "ai-review",
    name: "AI Code Review",
    description: hasErrors
      ? `Found ${findingsCount} issue(s) requiring attention`
      : `Review complete. ${findingsCount} suggestion(s)`,
    prId,
  });
}

export async function assignReviewer(
  platform: PlatformClient,
  repo: string,
  prId: number,
  authorAccountId: string
): Promise<boolean> {
  const [error] = await attempt(() => platform.assignPR(repo, prId, authorAccountId));
  if (error) {
    const message = error.message;
    logger.error({ err: message }, "Failed to assign PR");
    return false;
  }

  logger.info({ repo: repo, prId: prId }, "PR assigned to author");
  return true;
}
