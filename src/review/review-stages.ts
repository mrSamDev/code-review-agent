import type { DatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";
import type { PlatformContext } from "@/contexts/platform-context";
import { getConfig } from "@/config";
import { createFallbackLlm } from "@/lib/llm/factory";
import { createChildLogger } from "@/observability/logger";
import { emitEvent } from "@/observability/runtime-events";
import type { ReviewRequest } from "@/review/diff-fetch";
import type { DiffChunk } from "@/review/diff-types";
import type { ReviewComment } from "@/review/parse-response";
import { persistAndPostStage, reviewChunksStage, setBuildStatusStage } from "@/review/pipeline";
import { prepareContextStage } from "@/review/pipeline/prepare-context";
import { EMPTY_RETRIEVAL } from "@/review/pipeline-types";
import { assignReviewer, finalizeJob } from "@/review/review-status";
import { measureStage } from "@/review/stage";

const logger = createChildLogger({ component: "review" });

export interface ReviewStagesResult {
  prId: number;
  totalChunks: number;
  reviewedChunks: number;
  comments: ReviewComment[];
  skippedFiles: string[];
  commentsPosted: number;
  reviewerAssigned: boolean;
  chunkErrors: number;
  degraded: boolean;
  warnings: string[];
}

export async function runReviewStages(
  dbCtx: DatabaseContext,
  llmCtx: LLMContext,
  platformCtx: PlatformContext,
  request: ReviewRequest,
  jobId: string | undefined,
  workerManaged: boolean,
  chunkConcurrency: number,
  chunks: DiffChunk[],
  reviewable: DiffChunk[],
  skipped: string[]
): Promise<ReviewStagesResult> {
  const warnings: string[] = [];

  const contextResult = await measureStage("prepareContext", () =>
    prepareContextStage({
      db: dbCtx.db,
      redis: dbCtx.redis,
      llm: llmCtx.llm,
      repo: request.repo,
      authorId: request.authorAccountId,
      chunks: reviewable,
      memoryEnabled: true,
      prId: String(request.prId),
    })
  );

  const { rulesText, memoryContext, retrievalResult } = extractContextData(contextResult, warnings);

  const reviewResult = await measureStage("reviewChunks", () =>
    reviewChunksStage({
      db: dbCtx.db,
      redis: dbCtx.redis,
      llm: llmCtx.llm,
      fallbackLlm: createFallbackLlm(getConfig()),
      semaphore: llmCtx.semaphore,
      platform: platformCtx.platform,
      chunks: reviewable,
      rulesText,
      memoryContext,
      concurrency: chunkConcurrency,
      memoryItemsUsed: retrievalResult.patternCount,
      repo: request.repo,
      commitHash: request.commitHash,
    })
  );

  const { comments, chunkErrors } = await validateReviewResult(reviewResult, reviewable, platformCtx, request);

  const persistData = await runPersistStage(
    platformCtx,
    dbCtx,
    request,
    comments,
    retrievalResult,
    reviewable.length,
    jobId,
    workerManaged
  );

  const reviewerAssigned = await assignReviewer(
    platformCtx.platform,
    request.repo,
    request.prId,
    request.authorAccountId
  );

  logger.info({ commentsPosted: persistData.commentsPosted, reviewerAssigned }, "Review complete");
  if (!workerManaged && jobId) {
    await finalizeJob(jobId, "done", comments.length, undefined, dbCtx.db);
  }

  return buildResult(request, chunks, reviewable, skipped, comments, chunkErrors, persistData, reviewerAssigned, warnings);
}

function extractContextData(
  contextResult: Awaited<ReturnType<typeof prepareContextStage>>,
  warnings: string[],
): { rulesText: string; memoryContext: string; retrievalResult: typeof EMPTY_RETRIEVAL } {
  if (!contextResult.ok) {
    const msg = `Context preparation failed: ${contextResult.error.message}`;
    logger.warn({ reason: contextResult.error.message }, msg);
    warnings.push(msg);
    emitEvent({
      type: "review_warning",
      metadata: { stage: "prepareContext", reason: contextResult.error.message },
    });
  }

  return {
    rulesText: contextResult.ok ? contextResult.data.rulesText : "",
    memoryContext: contextResult.ok ? contextResult.data.memoryContext : "",
    retrievalResult: contextResult.ok ? contextResult.data.retrievalResult : EMPTY_RETRIEVAL,
  };
}

async function validateReviewResult(
  reviewResult: Awaited<ReturnType<typeof reviewChunksStage>>,
  reviewable: DiffChunk[],
  platformCtx: PlatformContext,
  request: ReviewRequest,
): Promise<{ comments: ReviewComment[]; chunkErrors: number }> {
  if (!reviewResult.ok) {
    await setBuildStatusStage({
      platform: platformCtx.platform,
      repo: request.repo,
      commitHash: request.commitHash,
      comments: [],
      errorReason: reviewResult.error.message,
      prId: request.prId,
    });
    throw new Error(`Review failed at stage reviewChunks: ${reviewResult.error.message}`);
  }

  const { comments, chunkErrors } = reviewResult.data;

  if (reviewable.length > 0 && chunkErrors === reviewable.length) {
    const msg = `All ${reviewable.length} chunk reviews failed. Check LLM availability.`;
    await setBuildStatusStage({
      platform: platformCtx.platform,
      repo: request.repo,
      commitHash: request.commitHash,
      comments: [],
      errorReason: msg,
      prId: request.prId,
    });
    throw new Error(msg);
  }

  return { comments, chunkErrors };
}

async function runPersistStage(
  platformCtx: PlatformContext,
  dbCtx: DatabaseContext,
  request: ReviewRequest,
  comments: ReviewComment[],
  retrievalResult: typeof EMPTY_RETRIEVAL,
  totalFiles: number,
  jobId: string | undefined,
  workerManaged: boolean,
): Promise<{ commentsPosted: number }> {
  try {
    const persistData = await persistAndPostStage({
      platform: platformCtx.platform,
      comments,
      request,
      retrievalResult,
      totalFiles,
      totalComments: comments.length,
      memoryStrategy: "episodic_v1",
      db: dbCtx.db,
      semaphore: platformCtx.commentPostSemaphore,
    });

    await setBuildStatusStage({
      platform: platformCtx.platform,
      repo: request.repo,
      commitHash: request.commitHash,
      comments,
      prId: request.prId,
      postedCount: persistData.commentsPosted,
    });

    return persistData;
  } catch (err) {
    try {
      await setBuildStatusStage({
        platform: platformCtx.platform,
        repo: request.repo,
        commitHash: request.commitHash,
        comments,
        errorReason: (err as Error).message,
        prId: request.prId,
      });
    } catch {
      /* best-effort; build status failure is non-critical */
    }
    if (!workerManaged && jobId) {
      await finalizeJob(jobId, "failed", comments.length, (err as Error).message, dbCtx.db);
    }
    throw err;
  }
}

function buildResult(
  request: ReviewRequest,
  chunks: DiffChunk[],
  reviewable: DiffChunk[],
  skipped: string[],
  comments: ReviewComment[],
  chunkErrors: number,
  persistData: { commentsPosted: number },
  reviewerAssigned: boolean,
  warnings: string[],
): ReviewStagesResult {
  return {
    prId: request.prId,
    totalChunks: chunks.length,
    reviewedChunks: reviewable.length - chunkErrors,
    comments,
    skippedFiles: skipped,
    commentsPosted: persistData.commentsPosted,
    reviewerAssigned,
    chunkErrors,
    degraded: warnings.length > 0,
    warnings,
  };
}
