import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findingOutcomes, findings } from "@/memory/schema";

export async function getFindingByCommentId(
  db: Db,
  bitbucketCommentId: string
): Promise<typeof findings.$inferSelect | null> {
  const result = await db
    .select()
    .from(findings)
    .where(eq(findings.bitbucketCommentId, bitbucketCommentId))
    .limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function getFindingById(
  db: Db,
  findingId: string
): Promise<typeof findings.$inferSelect | null> {
  const result = await db.select().from(findings).where(eq(findings.id, findingId)).limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function selectStuckPendingFindings(
  db: Db,
  olderThanMinutes: number = 5
): Promise<Array<typeof findings.$inferSelect>> {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60 * 1000);
  return db
    .select()
    .from(findings)
    .where(and(eq(findings.status, "pending"), lt(findings.createdAt, cutoff)));
}

export async function recentDismissedOnFiles(
  db: Db,
  repo: string,
  paths: string[],
  withinDays: number = 30
): Promise<
  Array<{
    id: string;
    filePath: string;
    message: string;
    outcomeStatus: string;
  }>
> {
  if (paths.length === 0) return [];

  const since = new Date(Date.now() - withinDays * 24 * 60 * 60 * 1000);

  const rows = await db
    .select({
      id: findings.id,
      filePath: findings.filePath,
      message: findings.message,
      outcomeStatus: findingOutcomes.status,
    })
    .from(findings)
    .innerJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(
      and(
        eq(findings.repo, repo),
        inArray(findings.filePath, paths),
        eq(findingOutcomes.status, "dismissed"),
        gte(findings.createdAt, since)
      )
    )
    .orderBy(desc(findings.createdAt))
    .limit(20);

  return rows.map((row) => ({
    id: row.id,
    filePath: row.filePath,
    message: row.message,
    outcomeStatus: row.outcomeStatus ?? "dismissed",
  }));
}
