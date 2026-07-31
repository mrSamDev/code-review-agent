import { and, desc, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findingOutcomes, findings } from "@/memory/schema";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function getDirPrefixes(paths: string[]): string[] {
  const dirs = new Set<string>();
  for (const p of paths) {
    const parts = p.split("/");
    if (parts.length > 1) {
      dirs.add(`${parts.slice(0, -1).join("/")}/%`);
    }
  }
  return Array.from(dirs);
}

/**
 * Simple retrieval: one SQL query, no embeddings, no tiers, no pipeline.
 *
 * Fetches recent findings for repo + file paths, excludes dismissed ones,
 * returns formatted context string for prompt injection.
 */
export async function retrieveSimple(
  db: Db,
  repo: string,
  queryPaths: string[],
  limit: number = 20
): Promise<string> {
  const thirtyDaysAgo = new Date(Date.now() - THIRTY_DAYS_MS);
  const dirPrefixes = getDirPrefixes(queryPaths);

  const pathConditions = [];
  if (queryPaths.length > 0) {
    pathConditions.push(inArray(findings.filePath, queryPaths));
  }
  for (const prefix of dirPrefixes) {
    pathConditions.push(like(findings.filePath, prefix));
  }

  const conditions = [
    eq(findings.repo, repo),
    gte(findings.createdAt, thirtyDaysAgo),
    sql`(${findingOutcomes.status}::text IS NULL OR ${findingOutcomes.status}::text NOT IN ('dismissed', 'ignored'))`,
  ];

  if (pathConditions.length > 0) {
    const pathOr = or(...pathConditions);
    if (pathOr) conditions.push(pathOr);
  }

  const rows = await db
    .select({
      filePath: findings.filePath,
      message: findings.message,
      category: findings.category,
      severity: findings.severity,
      createdAt: findings.createdAt,
    })
    .from(findings)
    .leftJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(and(...conditions))
    .orderBy(desc(findings.createdAt))
    .limit(limit);

  if (rows.length === 0) {
    return "";
  }

  const lines: string[] = [`--- Past findings (${repo}, last 30 days) ---`];

  for (const row of rows) {
    const ageDays = Math.round((Date.now() - row.createdAt.getTime()) / (1000 * 60 * 60 * 24));
    lines.push(`- [${row.severity}] ${row.filePath}: ${row.message} (${ageDays}d ago)`);
  }

  return lines.join("\n");
}
