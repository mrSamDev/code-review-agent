import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findingOutcomes, findings } from "@/memory/schema";

export async function selectFindingsByCategory(
  db: Db,
  category: string
): Promise<Array<{ id: string }>> {
  return db.select({ id: findings.id }).from(findings).where(eq(findings.category, category));
}

export async function selectFindingsByAuthorAndCategory(
  db: Db,
  authorId: string,
  category: string
): Promise<Array<{ id: string }>> {
  return db
    .select({ id: findings.id })
    .from(findings)
    .where(and(eq(findings.authorId, authorId), eq(findings.category, category)));
}

export async function selectCategoriesByAuthor(
  db: Db,
  authorId: string
): Promise<Array<{ category: string }>> {
  return db
    .select({ category: findings.category })
    .from(findings)
    .where(eq(findings.authorId, authorId))
    .groupBy(findings.category);
}

export async function selectFindingsWithOutcomesByAuthorId(
  db: Db,
  authorId: string,
  limit: number = 50
): Promise<
  Array<{
    id: string;
    category: string;
    outcomeStatus: string | null;
    resolvedAt: Date | null;
    createdAt: Date;
  }>
> {
  return db
    .select({
      id: findings.id,
      category: findings.category,
      outcomeStatus: findingOutcomes.status,
      resolvedAt: findingOutcomes.resolvedAt,
      createdAt: findings.createdAt,
    })
    .from(findings)
    .leftJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(eq(findings.authorId, authorId))
    .limit(limit);
}
