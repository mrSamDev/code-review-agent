import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { retrievalLog } from "@/memory/schema";

export interface RetrievalLogInput {
  prId: string;
  repo: string;
  activeAtomIds?: string[];
  shadowAtomIds?: string[];
  rejectedItems?: string[];
  contextTokenCount?: number;
  retrievalVersion?: string;
}

export async function insertRetrievalLog(db: Db, input: RetrievalLogInput): Promise<void> {
  await db.insert(retrievalLog).values({
    prId: input.prId,
    repo: input.repo,
    activeAtomIds: input.activeAtomIds || [],
    shadowAtomIds: input.shadowAtomIds || [],
    rejectedItems: input.rejectedItems || [],
    contextTokenCount: input.contextTokenCount,
    retrievalVersion: input.retrievalVersion,
  });
}

export async function getRetrievalHistory(
  db: Db,
  prId: string,
  repo: string
): Promise<Array<typeof retrievalLog.$inferSelect>> {
  return db
    .select()
    .from(retrievalLog)
    .where(and(eq(retrievalLog.prId, prId), eq(retrievalLog.repo, repo)))
    .orderBy(desc(retrievalLog.reviewedAt))
    .limit(10);
}
