// Dead Letter Queue Management
// Provides utilities for inspecting and retrying failed jobs

import type { Job, Queue } from "bullmq";
import { createChildLogger } from "@/observability/logger";

const logger = createChildLogger({ component: "dead-letter-queue" });
const FAILED_STATUS = "failed" as const;

export interface DeadLetterStats {
  totalFailed: number;
  queues: Record<string, { failed: number; oldest?: Date; newest?: Date }>;
}

export interface FailedJobInfo {
  id: string;
  name: string;
  timestamp: number;
  attemptsMade: number;
  failedReason?: string;
  data: unknown;
}

export async function getFailedJobs(queue: Queue, start = 0, end = 100): Promise<FailedJobInfo[]> {
  const jobs = await queue.getJobs([FAILED_STATUS], start, end, true);

  return jobs
    .filter((job): job is Job => job !== undefined)
    .map((job) => ({
      id: job.id ?? "unknown",
      name: job.name,
      timestamp: job.timestamp,
      attemptsMade: job.attemptsMade,
      failedReason: job.failedReason,
      data: job.data,
    }));
}

export async function retryFailedJob(job: Job): Promise<void> {
  logger.info({ jobId: job.id, jobName: job.name }, "Retrying failed job");
  await job.retry();
  logger.info({ jobId: job.id, jobName: job.name }, "Job retry initiated");
}

export async function retryFailedJobs(
  queue: Queue,
  start = 0,
  end = 100
): Promise<{ retried: number; failed: number }> {
  const jobs = await queue.getJobs([FAILED_STATUS], start, end, true);
  let retried = 0;
  let failed = 0;

  for (const job of jobs) {
    try {
      await job.retry();
      retried++;
    } catch (err) {
      failed++;
      logger.error(
        { jobId: job.id, jobName: job.name, err: (err as Error).message },
        "Failed to retry job"
      );
    }
  }

  logger.info({ retried, failed, total: jobs.length }, "Batch retry completed");
  return { retried, failed };
}

export async function discardFailedJob(job: Job): Promise<void> {
  logger.info({ jobId: job.id, jobName: job.name }, "Discarding failed job");
  await job.remove();
}

export async function getDeadLetterStats(queues: Record<string, Queue>): Promise<DeadLetterStats> {
  const stats: DeadLetterStats = {
    totalFailed: 0,
    queues: {},
  };

  for (const [name, queue] of Object.entries(queues)) {
    const failed = await queue.getJobCounts(FAILED_STATUS);
    const failedJobs = await queue.getJobs([FAILED_STATUS], 0, 1, true);

    stats.queues[name] = {
      failed: failed.failed,
      oldest: failedJobs.length > 0 ? new Date(failedJobs[0].timestamp) : undefined,
      newest: failedJobs.length > 0 ? new Date(failedJobs[0].timestamp) : undefined,
    };
    stats.totalFailed += failed.failed;
  }

  return stats;
}

export async function checkDeadLetterThreshold(queue: Queue, threshold: number): Promise<boolean> {
  const counts = await queue.getJobCounts(FAILED_STATUS);

  if (counts.failed > threshold) {
    logger.error(
      { queueName: queue.name, failedCount: counts.failed, threshold },
      "Dead letter queue exceeds threshold"
    );
    return true;
  }

  return false;
}
