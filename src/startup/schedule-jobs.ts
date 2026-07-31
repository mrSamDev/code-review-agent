import type { Queue } from "bullmq";
import type { Logger } from "pino";
import { upsertJobScheduler } from "@/queue/index";

export async function scheduleCronJobs(
  logger: Logger,
  feedbackQueue: Queue,
  consolidationQueue: Queue
): Promise<void> {
  await upsertJobScheduler(feedbackQueue, "feedback-poll", "0 * * * *", {});
  logger.info("Feedback polling scheduled (hourly)");

  await upsertJobScheduler(consolidationQueue, "nightly-consolidation", "0 2 * * *", {});
  logger.info("Nightly consolidation scheduled (2 AM daily)");

  await upsertJobScheduler(consolidationQueue, "weekly-analytics", "0 6 * * 1", {});
  logger.info("Weekly analytics scheduled (Monday 6 AM)");
}
