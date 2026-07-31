import type { DatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";
import type { PlatformContext } from "@/contexts/platform-context";
import { createChildLogger } from "@/observability/logger";
import { buildStatusErrorsTotal } from "@/observability/metrics";
import type { ReviewRequest } from "@/review/diff-fetch";
import { executeReview, type PRReviewResult } from "@/review/execute-review";
import { setBuildStatusStage } from "@/review/pipeline";
import { finalizeJob, upsertReviewJob } from "@/review/review-status";

export type { PRReviewResult, ReviewRequest };

const logger = createChildLogger({ component: "review" });

export async function runReview(
  dbCtx: DatabaseContext,
  llmCtx: LLMContext,
  platformCtx: PlatformContext,
  request: ReviewRequest,
  reviewJobId?: string,
  chunkConcurrency?: number
): Promise<PRReviewResult> {
  const memoryEnabled = true;
  logger.info({ prId: request.prId, repo: request.repo, memoryEnabled }, "Starting review");

  let jobId = reviewJobId;
  if (!jobId) {
    try {
      jobId = await upsertReviewJob(
        {
          repo: request.repo,
          prId: request.prId,
          commitHash: request.commitHash,
          memoryEnabled: true,
        },
        dbCtx.db
      );
    } catch (err) {
      logger.error({ err: (err as Error).message }, "Failed to upsert review job");
      throw err;
    }
  }

  try {
    const result = await executeReview(
      dbCtx,
      llmCtx,
      platformCtx,
      request,
      jobId,
      !!reviewJobId,
      chunkConcurrency ?? 3
    );
    return result;
  } catch (err) {
    const error = err as Error;
    const message = error.message;
    logger.error({ prId: request.prId, err: message }, "Review failed");

    if (!reviewJobId && jobId) {
      await finalizeJob(jobId, "failed", 0, message, dbCtx.db);
    }

    const statusResult = await Promise.allSettled([
      setBuildStatusStage({
        platform: platformCtx.platform,
        repo: request.repo,
        commitHash: request.commitHash,
        comments: [],
        errorReason: message,
        prId: request.prId,
      }),
    ]);

    if (statusResult[0].status === "rejected") {
      logger.error(
        {
          err: (statusResult[0].reason as Error).message,
          prId: request.prId,
          originalError: message,
        },
        "Failed to set build status after review failure"
      );
      buildStatusErrorsTotal.inc();
    }

    throw error;
  }
}
