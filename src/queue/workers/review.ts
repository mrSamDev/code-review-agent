import { type Job, UnrecoverableError } from "bullmq";
import type { Redis } from "ioredis";
import type { DatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";
import type { ObservabilityContext } from "@/contexts/observability-context";
import { createPlatformContext } from "@/contexts/platform-context";
import { categorizeError } from "@/observability/error-categories";
import { getLogger } from "@/observability/logger";
import { reviewCompletedTotal } from "@/observability/metrics";
import { ErrorCategory, emitEvent } from "@/observability/runtime-events";
import { type TraceContext, traceAls } from "@/observability/trace-context";
import type { Db } from "@/db/client";
import * as reviewsQuery from "@/query/reviews";
import { runReview } from "@/review/orchestrator";
import { attempt } from "@/utils/result";

const logger = getLogger();

interface ReviewJobData {
  repo: string;
  prId: string;
  commitSha: string;
  authorId?: string | number;
  diffHref: string;
  authorAccountId: string | number;
  authorName: string;
  eventKey: string;
  traceId?: string;
  platform?: string;
}

export async function processReviewJob(
  job: Job<ReviewJobData>,
  dbCtx: DatabaseContext,
  llmCtx: LLMContext,
  redis: Redis,
  observabilityCtx: ObservabilityContext,
  chunkConcurrency: number,
  workerId: string
): Promise<void> {
  const { repo, prId, commitSha, diffHref, authorName, eventKey, platform } = job.data;
  const authorId = job.data.authorId != null ? String(job.data.authorId) : undefined;
  const authorAccountId = String(job.data.authorAccountId);
  if (!diffHref) {
    throw new UnrecoverableError(`Missing diffHref for ${repo}#${prId}`);
  }
  const traceId = job.data.traceId ?? `gen-${job.id}`;
  const platformName = platform === "github" ? "github" : "bitbucket";
  const platformCtx = createPlatformContext(platformName, redis);

  const db = dbCtx.db;
  const startedAt = new Date();

  const reviewJob = await reviewsQuery.upsertReviewJob(db, {
    repo,
    prId: String(prId),
    commitSha,
    status: "running",
    traceId,
    startedAt,
    errorMessage: null,
  });
  const reviewJobId = reviewJob.id;

  const traceCtx: TraceContext = {
    traceId,
    reviewId: reviewJobId,
    workerId: workerId || `w-${process.pid}`,
    attemptNumber: job.attemptsMade + 1,
    eventBuffer: observabilityCtx.eventBuffer,
  };

  logger.info({ jobId: job.id, repo, prId, reviewJobId, traceId }, "Processing review job");

  await traceAls.run(traceCtx, async () => {
    emitEvent({ type: "review_started", metadata: { repo, prId } });

    const [error, result] = await attempt(() =>
      runReview(
        dbCtx,
        llmCtx,
        platformCtx,
        {
          prId: Number(prId),
          repo,
          authorAccountId,
          authorName,
          authorId,
          diffHref,
          commitHash: commitSha,
          eventKey,
        },
        reviewJobId,
        chunkConcurrency
      )
    );

    const durationMs = Date.now() - startedAt.getTime();

    if (error) {
      await handleReviewError(error, job, db, reviewJobId, durationMs);
      return;
    }

    await handleReviewSuccess(result, db, reviewJobId, durationMs);
  });
}

async function handleReviewError(
  error: Error,
  job: Job<ReviewJobData>,
  db: Db,
  reviewJobId: string,
  durationMs: number,
): Promise<never> {
  const errorMessage = error.message;
  const errorCategory = categorizeError(error);
  const maxAttempts = (job.opts.attempts as number | undefined) ?? 3;
  const terminalCategories: string[] = [ErrorCategory.LLM_SCHEMA_ERROR, ErrorCategory.OOM];

  if (terminalCategories.includes(errorCategory)) {
    logger.error({ reviewJobId, errorCategory, error }, "Terminal error category, moving to DLQ");
    await reviewsQuery.updateReviewJob(db, reviewJobId, {
      status: "failed",
      errorMessage: `${errorMessage} (terminal)`,
      completedAt: new Date(),
    });
    emitEvent({
      type: "review_failed",
      durationMs,
      errorCategory,
      metadata: { errorCategory, durationMs, movedToDlq: true },
    });
    throw new UnrecoverableError(errorMessage);
  }

  if (job.attemptsMade + 1 >= maxAttempts) {
    logger.error({ reviewJobId, error, attempts: job.attemptsMade }, "Review job failed after max retries, moving to DLQ");
    await reviewsQuery.updateReviewJob(db, reviewJobId, {
      status: "failed",
      errorMessage: `${errorMessage} (moved to DLQ)`,
      completedAt: new Date(),
    });
    emitEvent({
      type: "review_failed",
      durationMs,
      errorCategory,
      metadata: { errorCategory, durationMs, movedToDlq: true },
    });
    throw new UnrecoverableError(errorMessage);
  }

  await reviewsQuery.updateReviewJob(db, reviewJobId, {
    status: "failed",
    errorMessage,
    completedAt: new Date(),
  });

  emitEvent({
    type: "review_failed",
    durationMs,
    errorCategory,
    metadata: { errorCategory, durationMs },
  });

  logger.error({ reviewJobId, error, attempts: job.attemptsMade }, "Review job failed");
  throw error;
}

async function handleReviewSuccess(
  result: { comments: { length: number } },
  db: Db,
  reviewJobId: string,
  durationMs: number,
): Promise<void> {
  await reviewsQuery.updateReviewJob(db, reviewJobId, {
    status: "done",
    findingsCount: result.comments.length,
    completedAt: new Date(),
  });

  reviewCompletedTotal.inc();
  emitEvent({
    type: "review_completed",
    durationMs,
    metadata: { findingsCount: result.comments.length, durationMs },
  });

  logger.info({ reviewJobId, findingsCount: result.comments.length }, "Review job completed");
}
