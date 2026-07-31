import { and, eq, sql } from "drizzle-orm";

import type { Db } from "@/db/client";
import { findingOutcomes, findings } from "@/memory/schema";
import { getLogger } from "@/observability/logger";


export interface BiasMetrics {
  authorId: string;
  category: string;
  totalFindings: number;
  authorDismissRate: number;
  baselineDismissRate: number;
  deviation: number;
  flagged: boolean;
}

export interface BiasDashboard {
  generatedAt: Date;
  flaggedAuthors: Array<{
    authorId: string;
    category: string;
    deviation: number;
    authorDismissRate: number;
    baselineDismissRate: number;
  }>;
  categoryBaselines: Array<{
    category: string;
    totalFindings: number;
    avgDismissRate: number;
  }>;
  summary: {
    totalAuthors: number;
    flaggedCount: number;
    mostDeviatedCategory: string | null;
  };
}


async function calculateDismissalRate(db: Db, findingIds: string[]): Promise<number> {
  if (findingIds.length === 0) return 0;

  const outcomes = await db
    .select({ status: findingOutcomes.status })
    .from(findings)
    .innerJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(eq(findings.id, findingIds[0])); // Simplified - in production batch this

  if (outcomes.length === 0) return 0;

  const dismissed = outcomes.filter((o) => o.status === "dismissed").length;
  return dismissed / outcomes.length;
}

/** Pure SQL — no cached state. */
export async function getBiasMetrics(db: Db, daysBack: number = 30): Promise<BiasMetrics[]> {
  const cutoff = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);

  // Authors with findings in time window
  const authorCategories = await db
    .select({
      authorId: findings.authorId,
      category: findings.category,
    })
    .from(findings)
    .where(
      and(
        eq(findings.repo, findings.repo), // Placeholder - should filter by repo if needed
        sql`${findings.createdAt} >= ${cutoff}`
      )
    )
    .groupBy(findings.authorId, findings.category);

  const metrics: BiasMetrics[] = [];

  for (const { authorId, category } of authorCategories) {
    if (!authorId) continue;

    // Author's findings in this category
    const authorFindings = await db
      .select({ id: findings.id })
      .from(findings)
      .where(
        and(
          eq(findings.authorId, authorId),
          eq(findings.category, category),
          sql`${findings.createdAt} >= ${cutoff}`
        )
      );

    // All findings in this category (baseline)
    const baselineFindings = await db
      .select({ id: findings.id })
      .from(findings)
      .where(and(eq(findings.category, category), sql`${findings.createdAt} >= ${cutoff}`));

    const authorDismissRate = await calculateDismissalRate(
      db,
      authorFindings.map((f) => f.id)
    );
    const baselineDismissRate = await calculateDismissalRate(
      db,
      baselineFindings.map((f) => f.id)
    );

    const deviation = Math.abs(authorDismissRate - baselineDismissRate);
    const flagged = deviation > 0.3; // Default threshold

    metrics.push({
      authorId,
      category,
      totalFindings: authorFindings.length,
      authorDismissRate,
      baselineDismissRate,
      deviation,
      flagged,
    });
  }

  return metrics;
}


const logger = getLogger();

export async function generateBiasDashboard(db: Db, daysBack: number = 30): Promise<BiasDashboard> {
  const startTime = Date.now();
  const metrics = await getBiasMetrics(db, daysBack);

  const flaggedAuthors = metrics
    .filter((m) => m.flagged)
    .sort((a, b) => b.deviation - a.deviation)
    .slice(0, 20)
    .map((m) => ({
      authorId: m.authorId,
      category: m.category,
      deviation: m.deviation,
      authorDismissRate: m.authorDismissRate,
      baselineDismissRate: m.baselineDismissRate,
    }));

  // Calculate category baselines
  const categoryMap = new Map<string, { total: number; dismissRateSum: number; count: number }>();

  for (const m of metrics) {
    const existing = categoryMap.get(m.category) || {
      total: 0,
      dismissRateSum: 0,
      count: 0,
    };
    existing.total += m.totalFindings;
    existing.dismissRateSum += m.baselineDismissRate;
    existing.count += 1;
    categoryMap.set(m.category, existing);
  }

  const categoryBaselines = Array.from(categoryMap.entries())
    .map(([category, data]) => ({
      category,
      totalFindings: data.total,
      avgDismissRate: data.dismissRateSum / data.count,
    }))
    .sort((a, b) => b.totalFindings - a.totalFindings);

  const uniqueAuthors = new Set(metrics.map((m) => m.authorId));
  const mostDeviated =
    flaggedAuthors.length > 0
      ? flaggedAuthors.reduce((max, curr) => (curr.deviation > max.deviation ? curr : max)).category
      : null;

  const dashboard: BiasDashboard = {
    generatedAt: new Date(),
    flaggedAuthors,
    categoryBaselines,
    summary: {
      totalAuthors: uniqueAuthors.size,
      flaggedCount: flaggedAuthors.length,
      mostDeviatedCategory: mostDeviated,
    },
  };

  const latencyMs = Date.now() - startTime;
  logger.info(
    {
      authorCount: uniqueAuthors.size,
      flaggedCount: flaggedAuthors.length,
      latencyMs,
    },
    "Bias dashboard generated"
  );

  return dashboard;
}

export function formatBiasDashboard(dashboard: BiasDashboard): string {
  const lines: string[] = [];

  lines.push(`# Bias Dashboard (Last 30 Days)`);
  lines.push(`Generated: ${dashboard.generatedAt.toISOString()}`);
  lines.push("");

  lines.push("## Summary");
  lines.push(`- Total authors: ${dashboard.summary.totalAuthors}`);
  lines.push(`- Flagged for bias: ${dashboard.summary.flaggedCount}`);
  if (dashboard.summary.mostDeviatedCategory) {
    lines.push(`- Most deviated category: ${dashboard.summary.mostDeviatedCategory}`);
  }
  lines.push("");

  lines.push("## Category Baselines");
  lines.push("");
  for (const cat of dashboard.categoryBaselines.slice(0, 5)) {
    lines.push(
      `- **${cat.category}**: ${cat.totalFindings} findings, ${(cat.avgDismissRate * 100).toFixed(1)}% avg dismissal`
    );
  }
  lines.push("");

  if (dashboard.flaggedAuthors.length > 0) {
    lines.push("## ⚠️ Flagged Authors");
    lines.push("");
    for (const author of dashboard.flaggedAuthors.slice(0, 10)) {
      lines.push(
        `- \`${author.authorId}\` in \`${author.category}\`: ${(author.deviation * 100).toFixed(0)}% deviation`
      );
      lines.push(
        `  Author: ${(author.authorDismissRate * 100).toFixed(0)}% | Baseline: ${(author.baselineDismissRate * 100).toFixed(0)}%`
      );
    }
    lines.push("");
  } else {
    lines.push("## ✅ No Authors Flagged");
    lines.push("");
  }

  return lines.join("\n");
}
