import type { Job } from "bullmq";
import type { Pool } from "pg";
import { getLogger } from "@/observability/logger";
import { pollFeedback } from "@/queue/workers/feedback";
import { attempt } from "@/utils/result";

const logger = getLogger();

export async function processFeedbackJob(job: Job, httpPool: Pool): Promise<void> {
  logger.info({ jobId: job.id }, "Processing feedback poll job");

  const [error] = await attempt(() => pollFeedback(httpPool));
  if (error) {
    logger.error({ jobId: job.id, error }, "Feedback poll failed");
    throw error;
  }

  logger.info({ jobId: job.id }, "Feedback poll completed");
}
