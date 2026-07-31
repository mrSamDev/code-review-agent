import { type Job, Worker } from "bullmq";
import type { Redis } from "ioredis";
import type { DatabaseContext } from "@/contexts/database-context";
import { getLogger } from "@/observability/logger";
import { reviewJobsTotal } from "@/observability/metrics";

export interface WorkerHandle {
  worker: Worker;
  connection: Redis;
}

export async function startWorker(
  redis: Redis,
  processor: (job: Job) => Promise<void>,
  concurrency: number
): Promise<WorkerHandle> {
  const logger = getLogger();
  const connection = redis;

  const worker = new Worker(
    "review",
    async (job: Job) => {
      logger.info({ jobId: job.id, data: job.data }, "Processing review job");
      try {
        await processor(job);
        reviewJobsTotal.inc({ status: "done" });
        logger.info({ jobId: job.id }, "Review job completed");
      } catch (err) {
        reviewJobsTotal.inc({ status: "failed" });
        logger.error({ jobId: job.id, err }, "Review job failed");
        throw new Error("Review worker failed", { cause: err });
      }
    },
    {
      connection,
      concurrency,
    }
  );

  worker.on("error", (err) => {
    logger.error({ err }, "Worker error");
  });

  logger.info(`Review worker started with concurrency: ${concurrency}`);
  return { worker, connection };
}

export async function startFeedbackWorker(
  redis: Redis,
  processor: (job: Job) => Promise<void>,
  concurrency: number
): Promise<WorkerHandle> {
  const logger = getLogger();
  const connection = redis;

  const worker = new Worker(
    "feedback",
    async (job: Job) => {
      logger.info({ jobId: job.id }, "Processing feedback job");
      try {
        await processor(job);
        logger.info({ jobId: job.id }, "Feedback job completed");
      } catch (err) {
        logger.error({ jobId: job.id, err }, "Feedback job failed");
        throw new Error("Feedback worker failed", { cause: err });
      }
    },
    {
      connection,
      concurrency,
    }
  );

  worker.on("error", (err) => {
    logger.error({ err }, "Feedback worker error");
  });

  logger.info(`Feedback worker started with concurrency: ${concurrency}`);
  return { worker, connection };
}

export async function upsertJobScheduler(
  queue: import("bullmq").Queue,
  name: string,
  pattern: string,
  data: Record<string, unknown>
): Promise<void> {
  await queue.add(name, data, {
    repeat: { pattern },
    jobId: name,
  });
}

export async function stopWorker(handle: WorkerHandle, gracefulTimeoutMs = 15000): Promise<void> {
  // Attempt graceful close (waits for active jobs to finish)
  const graceful = handle.worker.close(false);
  let timer: NodeJS.Timeout | null = null;
  const timeout = new Promise<void>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Worker graceful close timed out")),
      gracefulTimeoutMs
    );
  });

  try {
    await Promise.race([graceful, timeout]);
  } catch {
    // Fall back to force close if jobs are stuck
    await handle.worker.close();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function startAnalyticsWorker(
  redis: Redis,
  dbCtx: DatabaseContext,
  exportDir: string | undefined
): Promise<WorkerHandle> {
  const logger = getLogger();
  const connection = redis;

  const worker = new Worker(
    "consolidation",
    async (job: Job) => {
      logger.info({ jobId: job.id }, "Processing analytics job");
      try {
        const { processWeeklyAnalyticsJob } = await import("./workers/weekly-analytics.ts");
        await processWeeklyAnalyticsJob(job, dbCtx, exportDir);
        logger.info({ jobId: job.id }, "Analytics job completed");
      } catch (err) {
        logger.error({ jobId: job.id, err }, "Analytics job failed");
        throw new Error("Analytics worker failed", { cause: err });
      }
    },
    {
      connection,
      concurrency: 1,
    }
  );

  worker.on("error", (err) => {
    logger.error({ err }, "Analytics worker error");
  });

  logger.info("Analytics worker started");
  return { worker, connection };
}
