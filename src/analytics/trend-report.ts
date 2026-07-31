import type { Db } from "@/db/client";
import { getLogger } from "@/observability/logger";
import * as findingsQuery from "@/query/findings-read";

export interface TrendReport {
  repo: string;
  period: {
    start: Date;
    end: Date;
  };
  topFindings: Array<{
    category: string;
    severity: string;
    count: number;
    changeFromPrevious: number;
  }>;
  topFiles: Array<{
    filePath: string;
    findingCount: number;
    avgSeverity: number;
  }>;
  resolutionMetrics: {
    totalFindings: number;
    resolvedCount: number;
    dismissedCount: number;
    pendingCount: number;
    resolutionRate: number;
  };
}

export function severityToNumber(severity: string): number {
  switch (severity) {
    case "error":
      return 4;
    case "warning":
      return 3;
    case "info":
      return 2;
    case "hint":
      return 1;
    default:
      return 0;
  }
}

export type FindingsRow = Awaited<
  ReturnType<typeof findingsQuery.selectFindingsByRepoAndDateRange>
>[number];

export interface CategoryAggregation {
  category: string;
  severity: string;
  count: number;
  changeFromPrevious: number;
}

export interface FileAggregation {
  filePath: string;
  findingCount: number;
  avgSeverity: number;
}

export interface ResolutionAggregation {
  totalFindings: number;
  resolvedCount: number;
  dismissedCount: number;
  pendingCount: number;
  resolutionRate: number;
}

export async function fetchPeriodFindings(
  db: Db,
  repo: string,
  periodStart: Date,
  periodEnd: Date,
  previousPeriodStart: Date
): Promise<{ current: FindingsRow[]; previous: FindingsRow[] }> {
  const [current, previous] = await Promise.all([
    findingsQuery.selectFindingsByRepoAndDateRange(db, repo, periodStart, periodEnd),
    findingsQuery.selectFindingsByRepoAndDateRange(db, repo, previousPeriodStart, periodStart),
  ]);
  return { current, previous };
}

export function aggregateByCategory(
  currentFindings: FindingsRow[],
  previousFindings: FindingsRow[]
): CategoryAggregation[] {
  const categoryCounts = new Map<string, number>();
  const previousCategoryCounts = new Map<string, number>();

  for (const finding of currentFindings) {
    const key = `${finding.category}|${finding.severity}`;
    categoryCounts.set(key, (categoryCounts.get(key) || 0) + 1);
  }

  for (const finding of previousFindings) {
    const key = `${finding.category}|${finding.severity}`;
    previousCategoryCounts.set(key, (previousCategoryCounts.get(key) || 0) + 1);
  }

  return Array.from(categoryCounts.entries())
    .map(([key, count]) => {
      const [category, severity] = key.split("|");
      const previousCount = previousCategoryCounts.get(key) || 0;
      return { category, severity, count, changeFromPrevious: count - previousCount };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
}

export function aggregateByFile(findings: FindingsRow[]): FileAggregation[] {
  const fileCounts = new Map<string, { count: number; severitySum: number }>();

  for (const finding of findings) {
    if (!finding.filePath) continue;
    const existing = fileCounts.get(finding.filePath) || { count: 0, severitySum: 0 };
    existing.count += 1;
    existing.severitySum += severityToNumber(finding.severity);
    fileCounts.set(finding.filePath, existing);
  }

  return Array.from(fileCounts.entries())
    .map(([filePath, data]) => ({
      filePath,
      findingCount: data.count,
      avgSeverity: data.severitySum / data.count,
    }))
    .sort((a, b) => b.findingCount - a.findingCount)
    .slice(0, 10);
}

export function calculateResolutionMetrics(findings: FindingsRow[]): ResolutionAggregation {
  const outcomes = findings
    .map((f) => f.outcomeStatus)
    .filter((s): s is string => s !== null && s !== undefined);
  const resolvedCount = outcomes.filter((s) => s === "resolved").length;
  const dismissedCount = outcomes.filter((s) => s === "dismissed").length;
  const pendingCount = outcomes.filter((s) => s === "pending" || s === "stale").length;

  const totalWithOutcome = resolvedCount + dismissedCount + pendingCount;
  const resolutionRate = totalWithOutcome > 0 ? resolvedCount / totalWithOutcome : 0;

  return {
    totalFindings: findings.length,
    resolvedCount,
    dismissedCount,
    pendingCount,
    resolutionRate,
  };
}

export function formatTrendReport(report: TrendReport): string {
  const lines: string[] = [];

  lines.push(`# Weekly Trend Report: ${report.repo}`);
  lines.push(
    `Period: ${report.period.start.toISOString().split("T")[0]} - ${report.period.end.toISOString().split("T")[0]}`
  );
  lines.push("");

  lines.push("## Top Findings");
  lines.push("");
  for (const finding of report.topFindings) {
    const change =
      finding.changeFromPrevious >= 0
        ? `+${finding.changeFromPrevious}`
        : `${finding.changeFromPrevious}`;
    lines.push(
      `- **${finding.category}** (${finding.severity}): ${finding.count} findings (${change})`
    );
  }
  lines.push("");

  lines.push("## Hotspot Files");
  lines.push("");
  for (const file of report.topFiles) {
    lines.push(
      `- \`${file.filePath}\`: ${file.findingCount} findings, avg severity: ${file.avgSeverity.toFixed(1)}`
    );
  }
  lines.push("");

  lines.push("## Resolution Metrics");
  lines.push("");
  lines.push(`- Total findings: ${report.resolutionMetrics.totalFindings}`);
  lines.push(
    `- Resolved: ${report.resolutionMetrics.resolvedCount} (${(report.resolutionMetrics.resolutionRate * 100).toFixed(1)}%)`
  );
  lines.push(`- Dismissed: ${report.resolutionMetrics.dismissedCount}`);
  lines.push(`- Pending: ${report.resolutionMetrics.pendingCount}`);
  lines.push("");

  return lines.join("\n");
}

const logger = getLogger();

/** Pure SQL aggregation — no LLM, no persisted state. */
export async function generateTrendReport(
  db: Db,
  repo: string,
  weeksAgo: number = 1
): Promise<TrendReport> {
  const now = new Date();
  const weeksMs = weeksAgo * 7 * 24 * 60 * 60 * 1000;
  const previousWeeksMs = (weeksAgo + 1) * 7 * 24 * 60 * 60 * 1000;

  const periodStart = new Date(now.getTime() - weeksMs);
  const periodEnd = now;
  const previousPeriodStart = new Date(now.getTime() - previousWeeksMs);

  // Fetch both periods in parallel
  const { current: currentFindings, previous: previousFindings } = await fetchPeriodFindings(
    db,
    repo,
    periodStart,
    periodEnd,
    previousPeriodStart
  );

  const topFindings = aggregateByCategory(currentFindings, previousFindings);
  const topFiles = aggregateByFile(currentFindings);
  const resolutionMetrics = calculateResolutionMetrics(currentFindings);

  const report: TrendReport = {
    repo,
    period: { start: periodStart, end: periodEnd },
    topFindings,
    topFiles,
    resolutionMetrics,
  };

  logger.info(
    {
      repo,
      findingsCount: currentFindings.length,
      resolutionRate: `${(resolutionMetrics.resolutionRate * 100).toFixed(1)}%`,
    },
    "Trend report generated"
  );

  return report;
}
