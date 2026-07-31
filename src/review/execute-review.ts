import type { DatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";
import type { PlatformContext } from "@/contexts/platform-context";
import { createChildLogger } from "@/observability/logger";
import { reviewCompletedTotal, reviewEarlyExitTotal } from "@/observability/metrics";
import { emitEvent } from "@/observability/runtime-events";
import type { ReviewRequest } from "@/review/diff-fetch";
import { fetchDiffStage, handleNoReviewableFiles, setBuildStatusStage } from "@/review/pipeline";
import { type ReviewStagesResult, runReviewStages } from "@/review/review-stages";
import { finalizeJob } from "@/review/review-status";

const logger = createChildLogger({ component: "review" });

export type { ReviewStagesResult as PRReviewResult } from "@/review/review-stages";

export async function executeReview(
  dbCtx: DatabaseContext,
  llmCtx: LLMContext,
  platformCtx: PlatformContext,
  request: ReviewRequest,
  jobId: string | undefined,
  workerManaged: boolean,
  chunkConcurrency: number
): Promise<ReviewStagesResult> {
  const startTime = Date.now();

  await postStartComment(platformCtx.platform, request.repo, request.prId);

  const diffResult = await fetchDiffStage({ platform: platformCtx.platform, request });
  if (!diffResult.ok) {
    await setBuildStatusStage({
      platform: platformCtx.platform,
      repo: request.repo,
      commitHash: request.commitHash,
      comments: [],
      errorReason: diffResult.error.message,
      prId: request.prId,
    });
    throw new Error(
      `Review failed at stage ${diffResult.error.stage}: ${diffResult.error.message}`
    );
  }

  const { chunks, reviewable, skipped } = diffResult.data;

  if (reviewable.length === 0) {
    return handleEmptyReview(platformCtx, dbCtx, request, jobId, workerManaged, startTime, chunks, skipped);
  }

  return runReviewStages(
    dbCtx,
    llmCtx,
    platformCtx,
    request,
    jobId,
    workerManaged,
    chunkConcurrency,
    chunks,
    reviewable,
    skipped
  );
}

async function postStartComment(
  platform: PlatformContext["platform"],
  repo: string,
  prId: number,
): Promise<void> {
  try {
    await platform.createComment(repo, prId, "Review started by PR agent please wait");
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "Failed to post review start comment");
  }
}

async function handleEmptyReview(
  platformCtx: PlatformContext,
  dbCtx: DatabaseContext,
  request: ReviewRequest,
  jobId: string | undefined,
  workerManaged: boolean,
  startTime: number,
  chunks: unknown[],
  skipped: string[],
): Promise<ReviewStagesResult> {
  logger.info("No reviewable files found");
  await handleNoReviewableFiles(platformCtx.platform, request.repo, request.prId);
  await setBuildStatusStage({
    platform: platformCtx.platform,
    repo: request.repo,
    commitHash: request.commitHash,
    comments: [],
    prId: request.prId,
  });

  if (!workerManaged && jobId) {
    await finalizeJob(jobId, "done", 0, undefined, dbCtx.db);
  }

  reviewCompletedTotal.inc();
  reviewEarlyExitTotal.inc();
  emitEvent({
    type: "review_completed",
    durationMs: Date.now() - startTime,
    metadata: { findingsCount: 0 },
  });

  return {
    prId: request.prId,
    totalChunks: chunks.length,
    reviewedChunks: 0,
    comments: [],
    skippedFiles: skipped,
    commentsPosted: 0,
    reviewerAssigned: false,
    chunkErrors: 0,
    degraded: false,
    warnings: [],
  };
}
