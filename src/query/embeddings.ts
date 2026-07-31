import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { embeddingCache } from "@/memory/schema";

export async function getEmbeddingByHashModel(
  db: Db,
  contentHash: string,
  model: string
): Promise<typeof embeddingCache.$inferSelect | null> {
  const result = await db
    .select()
    .from(embeddingCache)
    .where(and(eq(embeddingCache.contentHash, contentHash), eq(embeddingCache.model, model)))
    .limit(1);

  return result.length > 0 ? result[0] : null;
}

export async function updateEmbeddingLastAccessed(db: Db, id: string): Promise<void> {
  await db
    .update(embeddingCache)
    .set({ lastAccessedAt: new Date() })
    .where(eq(embeddingCache.id, id));
}

export async function insertEmbedding(
  db: Db,
  input: {
    contentHash: string;
    model: string;
    embedding: number[];
  }
): Promise<void> {
  await db
    .insert(embeddingCache)
    .values(input as typeof embeddingCache.$inferInsert)
    .onConflictDoNothing();
}
