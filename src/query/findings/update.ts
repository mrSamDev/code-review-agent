import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findings } from "@/memory/schema";

export async function updateFindingStatus(
  db: Db,
  findingId: string,
  status: "pending" | "posted" | "failed",
  bitbucketCommentId?: string | null
): Promise<void> {
  const update: Record<string, unknown> = { status };
  if (bitbucketCommentId !== undefined) {
    update.bitbucketCommentId = bitbucketCommentId;
  }
  await db.update(findings).set(update).where(eq(findings.id, findingId));
}

export async function updateFindingCommentId(
  db: Db,
  findingId: string,
  bitbucketCommentId: string
): Promise<void> {
  await db.update(findings).set({ bitbucketCommentId }).where(eq(findings.id, findingId));
}

export async function deleteFindingsByIds(db: Db, findingIds: string[]): Promise<void> {
  if (findingIds.length === 0) return;
  await db.delete(findings).where(inArray(findings.id, findingIds));
}

export async function deleteFindingsByPr(db: Db, repo: string, prId: string): Promise<number> {
  const result = await db
    .delete(findings)
    .where(and(eq(findings.repo, repo), eq(findings.prId, prId)))
    .returning({ id: findings.id });
  return result.length;
}
