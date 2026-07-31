import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findingOutcomes, findings } from "@/memory/schema";

export async function selectFindingsInTimeWindow(
  db: Db,
  cutoffLower: Date,
  cutoffUpper: Date,
  limit: number = 100
): Promise<
  Array<{
    id: string;
    repo: string;
    prId: string;
    filePath: string;
    category: string;
    severity: string;
    message: string;
    bitbucketCommentId: string | null;
    outcomeStatus: string | null;
    pollCount: number | null;
    memoryStrategy: string | null;
    createdAt: Date;
  }>
> {
  return db
    .select({
      id: findings.id,
      repo: findings.repo,
      prId: findings.prId,
      filePath: findings.filePath,
      category: findings.category,
      severity: findings.severity,
      message: findings.message,
      bitbucketCommentId: findings.bitbucketCommentId,
      outcomeStatus: findingOutcomes.status,
      pollCount: findingOutcomes.pollCount,
      memoryStrategy: findings.memoryStrategy,
      createdAt: findings.createdAt,
    })
    .from(findings)
    .leftJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(and(gt(findings.createdAt, cutoffLower), lt(findings.createdAt, cutoffUpper)))
    .limit(limit);
}

export async function selectOldFindingsByRepoAndIds(
  db: Db,
  repo: string,
  findingIds: string[],
  cutoff: Date
): Promise<Array<{ id: string }>> {
  return db
    .select({ id: findings.id })
    .from(findings)
    .where(
      and(
        eq(findings.repo, repo),
        sql`${findings.createdAt} < ${cutoff}`,
        inArray(findings.id, findingIds)
      )
    );
}
