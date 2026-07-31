import type { Job } from "bullmq";
import type { Redis } from "ioredis";
import type { Pool } from "pg";
import type { Config } from "@/config";
import type { DatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";
import type { ObservabilityContext } from "@/contexts/observability-context";
import { startAnalyticsWorker, startFeedbackWorker, startWorker } from "@/queue/index";
import type { WorkerHandle } from "@/queue/workers";
import { processFeedbackJob } from "@/queue/workers/feedback-worker";
import { processReviewJob } from "@/queue/workers/review";

export interface Workers {
  review: WorkerHandle;
  feedback: WorkerHandle;
  analytics: WorkerHandle;
}

export interface WorkerDeps {
  redis: Redis;
  httpPool: Pool;
  dbCtx: DatabaseContext;
  llmCtx: LLMContext;
  observabilityCtx: ObservabilityContext;
  config: Config;
}

export async function startAllWorkers(deps: WorkerDeps): Promise<Workers> {
  const { redis, httpPool, dbCtx, llmCtx, observabilityCtx, config } = deps;
  const workerId = config.WORKER_ID || `w-${process.pid}`;

  const reviewWorker = await startWorker(
    redis,
    (job: Job) =>
      processReviewJob(
        job,
        dbCtx,
        llmCtx,
        redis,
        observabilityCtx,
        config.CHUNK_CONCURRENCY,
        workerId
      ),
    config.WORKER_CONCURRENCY
  );

  const feedbackWorker = await startFeedbackWorker(
    redis,
    (job: Job) => processFeedbackJob(job, httpPool),
    config.FEEDBACK_WORKER_CONCURRENCY
  );

  const analyticsWorker = await startAnalyticsWorker(redis, dbCtx, config.ANALYTICS_EXPORT_DIR);

  return { review: reviewWorker, feedback: feedbackWorker, analytics: analyticsWorker };
}
