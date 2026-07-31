import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findingOutcomes, findings } from "@/memory/schema";

export async function selectDistinctReposFromFindings(db: Db): Promise<string[]> {
  const rows = await db.selectDistinct({ repo: findings.repo }).from(findings);
  return rows.map((r) => r.repo);
}

export async function selectFindingsWithOutcomesByRepo(
  db: Db,
  repo: string,
  since?: Date
): Promise<
  Array<{
    id: string;
    repo: string;
    filePath: string | null;
    category: string;
    severity: string;
    message: string;
    messageEmbedding: unknown;
    authorId: string | null;
    outcomeStatus: string | null;
  }>
> {
  return db
    .select({
      id: findings.id,
      repo: findings.repo,
      filePath: findings.filePath,
      category: findings.category,
      severity: findings.severity,
      message: findings.message,
      messageEmbedding: findings.messageEmbedding,
      authorId: findings.authorId,
      outcomeStatus: findingOutcomes.status,
    })
    .from(findings)
    .leftJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(
      since
        ? and(eq(findings.repo, repo), sql`${findings.createdAt} >= ${since}`)
        : eq(findings.repo, repo)
    )
    .orderBy(desc(findings.createdAt));
}

export async function selectFindingsByRepoPrFile(
  db: Db,
  repo: string,
  prId: string,
  filePath: string,
  limit: number = 5
): Promise<Array<{ id: string }>> {
  return db
    .select({ id: findings.id })
    .from(findings)
    .where(and(eq(findings.repo, repo), eq(findings.prId, prId), eq(findings.filePath, filePath)))
    .limit(limit);
}

export async function selectFindingsByRepoAndDateRange(
  db: Db,
  repo: string,
  startDate: Date,
  endDate: Date
): Promise<
  Array<{
    id: string;
    repo: string;
    filePath: string | null;
    category: string;
    severity: string;
    message: string;
    authorId: string | null;
    outcomeStatus: string | null;
    createdAt: Date;
  }>
> {
  return db
    .select({
      id: findings.id,
      repo: findings.repo,
      filePath: findings.filePath,
      category: findings.category,
      severity: findings.severity,
      message: findings.message,
      authorId: findings.authorId,
      outcomeStatus: findingOutcomes.status,
      createdAt: findings.createdAt,
    })
    .from(findings)
    .leftJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(
      and(
        eq(findings.repo, repo),
        gte(findings.createdAt, startDate),
        lt(findings.createdAt, endDate)
      )
    )
    .orderBy(desc(findings.createdAt));
}
