// Weekly Analytics Job
// Lightweight weekly reporting
// No LLM, no persistent state, pure SQL aggregation

import { formatBiasDashboard, generateBiasDashboard } from "@/analytics/bias-dashboard";
import { formatRepoInsights, generateRepoInsights } from "@/analytics/repo-insights";
import { formatTrendReport, generateTrendReport } from "@/analytics/trend-report";
import type { Db } from "@/db/client";
import { getLogger } from "@/observability/logger";
import * as findingsReadQuery from "@/query/findings-read";

const logger = getLogger();

export interface WeeklyAnalyticsResult {
  trendReports: Array<{ repo: string; report: string }>;
  biasDashboard: string;
  repoInsights: Array<{ repo: string; insights: string }>;
  summary: {
    reposProcessed: number;
    totalFindings: number;
    flaggedAuthors: number;
    insightsGenerated: number;
  };
}

export async function runWeeklyAnalytics(
  db: Db,
  options?: {
    repo?: string;
    skipTrendReports?: boolean;
    skipBiasDashboard?: boolean;
    skipRepoInsights?: boolean;
  }
): Promise<WeeklyAnalyticsResult> {
  const startTime = Date.now();
  const skipTrend = options?.skipTrendReports ?? false;
  const skipBias = options?.skipBiasDashboard ?? false;
  const skipInsights = options?.skipRepoInsights ?? false;

  logger.info({ options }, "Starting weekly analytics cycle");

  // Scope repos to those with findings
  const repos = options?.repo
    ? [options.repo]
    : await findingsReadQuery.selectDistinctReposFromFindings(db);

  const trendReports: Array<{ repo: string; report: string }> = [];
  const repoInsights: Array<{ repo: string; insights: string }> = [];
  let totalFindings = 0;
  let insightsGenerated = 0;

  // Generate trend report per repo
  if (!skipTrend) {
    for (const repo of repos) {
      try {
        const report = await generateTrendReport(db, repo, 1);
        const formatted = formatTrendReport(report);
        trendReports.push({ repo, report: formatted });
        totalFindings += report.resolutionMetrics.totalFindings;

        logger.info(
          { repo, findings: report.resolutionMetrics.totalFindings },
          "Trend report generated"
        );
      } catch (error) {
        logger.error({ repo, error }, "Failed to generate trend report");
      }
    }
  }

  // Bias dashboard (global, not per-repo)
  let biasDashboard = "";
  if (!skipBias) {
    try {
      const dashboard = await generateBiasDashboard(db, 30);
      biasDashboard = formatBiasDashboard(dashboard);
      logger.info({ flaggedCount: dashboard.summary.flaggedCount }, "Bias dashboard generated");
    } catch (error) {
      logger.error({ error }, "Failed to generate bias dashboard");
    }
  }

  // Repo insights
  if (!skipInsights) {
    for (const repo of repos) {
      try {
        const insights = await generateRepoInsights(db, repo, 30);
        const formatted = formatRepoInsights(insights);
        repoInsights.push({ repo, insights: formatted });
        insightsGenerated += insights.insights.length;

        logger.info({ repo, insightsCount: insights.insights.length }, "Repo insights generated");
      } catch (error) {
        logger.error({ repo, error }, "Failed to generate repo insights");
      }
    }
  }

  const latencyMs = Date.now() - startTime;

  const result: WeeklyAnalyticsResult = {
    trendReports,
    biasDashboard,
    repoInsights,
    summary: {
      reposProcessed: repos.length,
      totalFindings,
      flaggedAuthors: biasDashboard
        ? parseInt(biasDashboard.match(/Flagged for bias: (\d+)/)?.[1] || "0", 10)
        : 0,
      insightsGenerated,
    },
  };

  logger.info(
    {
      reposProcessed: repos.length,
      totalFindings,
      insightsGenerated,
      latencyMs,
    },
    "Weekly analytics cycle completed"
  );

  return result;
}

export async function exportAnalyticsToFile(
  result: WeeklyAnalyticsResult,
  outputDir: string
): Promise<void> {
  const fs = await import("node:fs");
  const path = await import("node:path");

  const timestamp = new Date().toISOString().split("T")[0];

  // Ensure output dir exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Write trend reports
  for (const { repo, report } of result.trendReports) {
    const safeRepo = repo.replace(/[/\\]/g, "-");
    const filePath = path.join(outputDir, `trend-${safeRepo}-${timestamp}.md`);
    fs.writeFileSync(filePath, report);
  }

  // Write bias dashboard
  if (result.biasDashboard) {
    const filePath = path.join(outputDir, `bias-dashboard-${timestamp}.md`);
    fs.writeFileSync(filePath, result.biasDashboard);
  }

  // Write repo insights
  for (const { repo, insights } of result.repoInsights) {
    const safeRepo = repo.replace(/[/\\]/g, "-");
    const filePath = path.join(outputDir, `insights-${safeRepo}-${timestamp}.md`);
    fs.writeFileSync(filePath, insights);
  }

  logger.info(
    { outputDir, fileCount: result.trendReports.length + result.repoInsights.length + 1 },
    "Analytics exported to files"
  );
}
