import { eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findingOutcomes } from "@/memory/schema";

export type OutcomeStatus =
  | "pending"
  | "resolved"
  | "dismissed"
  | "stale"
  | "replied"
  | "inconclusive";

export async function insertOutcome(
  db: Db,
  findingId: string,
  status: OutcomeStatus = "pending"
): Promise<void> {
  await db.insert(findingOutcomes).values({ findingId, status });
}

export async function getOutcomeStatus(db: Db, findingId: string): Promise<OutcomeStatus | null> {
  const result = await db
    .select({ status: findingOutcomes.status })
    .from(findingOutcomes)
    .where(eq(findingOutcomes.findingId, findingId))
    .limit(1);

  return result.length > 0 ? (result[0].status as OutcomeStatus) : null;
}

export async function updateOutcome(
  db: Db,
  findingId: string,
  data: {
    status: OutcomeStatus;
    updatedAt: Date;
    resolvedAt?: Date | null;
    resolverUser?: string | null;
    replyCount?: number;
  }
): Promise<void> {
  await db.update(findingOutcomes).set(data).where(eq(findingOutcomes.findingId, findingId));
}

export async function getReplyCount(db: Db, findingId: string): Promise<number> {
  const result = await db
    .select({ replyCount: findingOutcomes.replyCount })
    .from(findingOutcomes)
    .where(eq(findingOutcomes.findingId, findingId))
    .limit(1);

  return result[0]?.replyCount || 0;
}

export async function incrementPollCounts(db: Db, findingIds: string[]): Promise<void> {
  if (findingIds.length === 0) return;

  await db
    .update(findingOutcomes)
    .set({
      pollCount: sql`${findingOutcomes.pollCount} + 1`,
      lastPolledAt: new Date(),
    })
    .where(inArray(findingOutcomes.findingId, findingIds));
}

export async function getOutcomesByFindingIds(
  db: Db,
  findingIds: string[]
): Promise<Array<{ status: string | null }>> {
  if (findingIds.length === 0) return [];

  return db
    .select({ status: findingOutcomes.status })
    .from(findingOutcomes)
    .where(inArray(findingOutcomes.findingId, findingIds));
}

export async function updateOutcomeStatus(
  db: Db,
  findingId: string,
  status: OutcomeStatus
): Promise<void> {
  await db
    .update(findingOutcomes)
    .set({ status, updatedAt: new Date() })
    .where(eq(findingOutcomes.findingId, findingId));
}
