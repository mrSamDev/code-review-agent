// Weekly Analytics Worker
// Processes weekly analytics jobs from the queue

import path from "node:path";
import type { Job } from "bullmq";
import { exportAnalyticsToFile, runWeeklyAnalytics } from "@/analytics/weekly-job";
import type { DatabaseContext } from "@/contexts/database-context";
import { getLogger } from "@/observability/logger";

const logger = getLogger();

export async function processWeeklyAnalyticsJob(
  job: Job,
  dbCtx: DatabaseContext,
  exportDir?: string
): Promise<void> {
  const startTime = Date.now();
  const db = dbCtx.db;

  try {
    logger.info({ jobId: job.id, data: job.data }, "Processing weekly analytics job");

    const result = await runWeeklyAnalytics(db, {
      repo: job.data.repo as string | undefined,
      skipTrendReports: job.data.skipTrendReports as boolean | false,
      skipBiasDashboard: job.data.skipBiasDashboard as boolean | false,
      skipRepoInsights: job.data.skipRepoInsights as boolean | false,
    });

    if (exportDir) {
      const _fs = await import("node:fs");
      const exportPath = path.join(
        exportDir,
        `analytics-${new Date().toISOString().split("T")[0]}`
      );
      await exportAnalyticsToFile(result, exportPath);
      logger.info({ exportPath }, "Analytics exported to files");
    }

    const durationMs = Date.now() - startTime;
    logger.info(
      {
        jobId: job.id,
        durationMs,
        reposProcessed: result.summary.reposProcessed,
        totalFindings: result.summary.totalFindings,
        flaggedAuthors: result.summary.flaggedAuthors,
        insightsGenerated: result.summary.insightsGenerated,
      },
      "Weekly analytics job completed"
    );
  } catch (error) {
    const durationMs = Date.now() - startTime;
    logger.error({ jobId: job.id, error, durationMs }, "Weekly analytics job failed");
    throw error;
  }
}
