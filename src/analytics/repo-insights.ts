import { and, eq, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { findingOutcomes, findings } from "@/memory/schema";
import { getLogger } from "@/observability/logger";

export interface InsightItem {
  type: "recurring_issue" | "hotspot_file" | "dismissed_rule" | "improvement";
  title: string;
  description: string;
  severity: "high" | "medium" | "low";
  data: Record<string, unknown>;
}

export interface RepoInsights {
  repo: string;
  period: {
    start: Date;
    end: Date;
  };
  insights: InsightItem[];
  metrics: {
    totalFindings: number;
    resolvedCount: number;
    dismissedCount: number;
    avgResolutionTimeDays: number | null;
  };
}


export function normalizeMessage(message: string): string {
  return message
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.,;:!?]/g, "")
    .replace(/\d+/g, "N") // Normalize numbers
    .trim();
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

export function calculateAvgResolutionTime(
  findings: Array<{ createdAt: Date; resolvedAt: Date | null }>
): number | null {
  const resolved = findings.filter((f) => f.resolvedAt && f.createdAt);
  if (resolved.length === 0) return null;

  const totalDays = resolved.reduce((sum, f) => {
    const diff = (f.resolvedAt!.getTime() - f.createdAt.getTime()) / (1000 * 60 * 60 * 24);
    return sum + diff;
  }, 0);

  return totalDays / resolved.length;
}


export function buildRecurringIssues(
  repoFindings: Array<{ message: string; category: string; severity: string }>,
  insights: InsightItem[],
  repo: string,
  daysBack: number
): void {
  const messageCounts = new Map<string, { count: number; category: string; severity: string }>();
  for (const finding of repoFindings) {
    const normalizedMessage = normalizeMessage(finding.message);
    const existing = messageCounts.get(normalizedMessage) || {
      count: 0,
      category: finding.category,
      severity: finding.severity,
    };
    existing.count += 1;
    messageCounts.set(normalizedMessage, existing);
  }

  for (const [message, data] of messageCounts.entries()) {
    if (data.count >= 5) {
      insights.push({
        type: "recurring_issue",
        title: `Recurring: ${message.slice(0, 80)}`,
        description: `Found ${data.count} times in ${repo} over the last ${daysBack} days`,
        severity: data.count >= 10 ? "high" : "medium",
        data: { category: data.category, count: data.count, message },
      });
    }
  }
}

export function buildHotspotFiles(
  repoFindings: Array<{ filePath: string | null; severity: string }>,
  insights: InsightItem[]
): void {
  const fileCounts = new Map<string, { count: number; severitySum: number }>();
  for (const finding of repoFindings) {
    if (!finding.filePath) continue;
    const existing = fileCounts.get(finding.filePath) || { count: 0, severitySum: 0 };
    existing.count += 1;
    existing.severitySum += severityToNumber(finding.severity);
    fileCounts.set(finding.filePath, existing);
  }

  const topFiles = Array.from(fileCounts.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5);

  for (const [filePath, data] of topFiles) {
    if (data.count >= 3) {
      insights.push({
        type: "hotspot_file",
        title: `Hotspot: ${filePath}`,
        description: `${data.count} findings, avg severity: ${(data.severitySum / data.count).toFixed(1)}`,
        severity: data.count >= 5 ? "high" : "medium",
        data: { filePath, findingCount: data.count, avgSeverity: data.severitySum / data.count },
      });
    }
  }
}

export function buildDismissedRules(
  repoFindings: Array<{ category: string; outcomeStatus: string | null }>,
  insights: InsightItem[]
): void {
  const categoryDismissals = new Map<string, { total: number; dismissed: number }>();
  for (const finding of repoFindings) {
    const existing = categoryDismissals.get(finding.category) || { total: 0, dismissed: 0 };
    existing.total += 1;
    if (finding.outcomeStatus === "dismissed") {
      existing.dismissed += 1;
    }
    categoryDismissals.set(finding.category, existing);
  }

  for (const [category, data] of categoryDismissals.entries()) {
    const dismissRate = data.dismissed / data.total;
    if (data.total >= 5 && dismissRate >= 0.5) {
      insights.push({
        type: "dismissed_rule",
        title: `High dismiss rate: ${category}`,
        description: `${(dismissRate * 100).toFixed(0)}% of ${category} findings dismissed (${data.dismissed}/${data.total})`,
        severity: dismissRate >= 0.7 ? "high" : "medium",
        data: { category, totalFindings: data.total, dismissedCount: data.dismissed, dismissRate },
      });
    }
  }
}

export function buildImprovementInsight(
  repoFindings: Array<{ outcomeStatus: string | null }>,
  insights: InsightItem[]
): void {
  const resolvedCount = repoFindings.filter((f) => f.outcomeStatus === "resolved").length;
  const totalWithOutcome = repoFindings.filter(
    (f) => f.outcomeStatus === "resolved" || f.outcomeStatus === "dismissed"
  ).length;
  const resolutionRate = totalWithOutcome > 0 ? resolvedCount / totalWithOutcome : 0;

  if (resolutionRate >= 0.6 && totalWithOutcome >= 10) {
    insights.push({
      type: "improvement",
      title: "Strong resolution rate",
      description: `${(resolutionRate * 100).toFixed(0)}% of findings resolved (${resolvedCount}/${totalWithOutcome})`,
      severity: "low",
      data: { resolutionRate, resolvedCount, totalWithOutcome },
    });
  }
}


export function formatRepoInsights(insights: RepoInsights): string {
  const lines: string[] = [];

  lines.push(`# Repo Insights: ${insights.repo}`);
  lines.push(
    `Period: ${insights.period.start.toISOString().split("T")[0]} - ${insights.period.end.toISOString().split("T")[0]}`
  );
  lines.push("");

  lines.push("## Metrics");
  lines.push(`- Total findings: ${insights.metrics.totalFindings}`);
  lines.push(`- Resolved: ${insights.metrics.resolvedCount}`);
  lines.push(`- Dismissed: ${insights.metrics.dismissedCount}`);
  if (insights.metrics.avgResolutionTimeDays) {
    lines.push(`- Avg resolution time: ${insights.metrics.avgResolutionTimeDays.toFixed(1)} days`);
  }
  lines.push("");

  if (insights.insights.length === 0) {
    lines.push("No significant insights for this period.");
    lines.push("");
  } else {
    lines.push("## Insights");
    lines.push("");

    for (const insight of insights.insights.slice(0, 10)) {
      const icon = insight.severity === "high" ? "🔴" : insight.severity === "medium" ? "🟡" : "🟢";
      lines.push(`${icon} **${insight.title}**`);
      lines.push(`   ${insight.description}`);
      lines.push("");
    }
  }

  return lines.join("\n");
}


const logger = getLogger();

/** Pure SQL aggregation. */
export async function generateRepoInsights(
  db: Db,
  repo: string,
  daysBack: number = 30
): Promise<RepoInsights> {
  const startTime = Date.now();
  const cutoff = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  const now = new Date();

  const insights: RepoInsights["insights"] = [];

  // Findings for repo in time window
  const repoFindings = await db
    .select({
      id: findings.id,
      filePath: findings.filePath,
      category: findings.category,
      severity: findings.severity,
      message: findings.message,
      outcomeStatus: findingOutcomes.status,
      resolvedAt: findingOutcomes.resolvedAt,
      createdAt: findings.createdAt,
    })
    .from(findings)
    .leftJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(and(eq(findings.repo, repo), sql`${findings.createdAt} >= ${cutoff}`));

  buildRecurringIssues(repoFindings, insights, repo, daysBack);
  buildHotspotFiles(repoFindings, insights);
  buildDismissedRules(repoFindings, insights);
  buildImprovementInsight(repoFindings, insights);

  // Aggregate metrics
  const resolvedCount = repoFindings.filter((f) => f.outcomeStatus === "resolved").length;
  const dismissedCount = repoFindings.filter((f) => f.outcomeStatus === "dismissed").length;
  const avgResolutionTimeDays = calculateAvgResolutionTime(repoFindings);

  const result: RepoInsights = {
    repo,
    period: { start: cutoff, end: now },
    insights: insights.sort((a, b) => {
      const severityOrder = { high: 3, medium: 2, low: 1 };
      return severityOrder[b.severity] - severityOrder[a.severity];
    }),
    metrics: {
      totalFindings: repoFindings.length,
      resolvedCount,
      dismissedCount,
      avgResolutionTimeDays,
    },
  };

  const latencyMs = Date.now() - startTime;
  logger.info(
    { repo, insightsCount: insights.length, totalFindings: repoFindings.length, latencyMs },
    "Repo insights generated"
  );

  return result;
}
