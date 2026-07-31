import { and, eq, gt, isNull, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { apiTokens } from "@/memory/schema";

export async function selectTokenByTokenId(
  db: Db,
  tokenId: string
): Promise<typeof apiTokens.$inferSelect | null> {
  const now = new Date();
  const rows = await db
    .select()
    .from(apiTokens)
    .where(
      and(
        eq(apiTokens.tokenId, tokenId),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now))
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function selectLegacyTokens(db: Db): Promise<Array<typeof apiTokens.$inferSelect>> {
  const now = new Date();
  return db
    .select()
    .from(apiTokens)
    .where(
      and(isNull(apiTokens.tokenId), or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now)))
    )
    .limit(1000);
}

export async function selectAllTokens(db: Db): Promise<Array<typeof apiTokens.$inferSelect>> {
  const now = new Date();
  return db
    .select()
    .from(apiTokens)
    .where(or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now)));
}

export async function selectTokensByUsername(
  db: Db,
  username: string
): Promise<Array<typeof apiTokens.$inferSelect>> {
  const now = new Date();
  return db
    .select()
    .from(apiTokens)
    .where(
      and(
        eq(apiTokens.username, username),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now))
      )
    );
}

export async function insertToken(
  db: Db,
  input: {
    username: string;
    tokenHash: string;
    tokenId: string;
    scope: string;
    expiresAt?: Date | null;
  }
): Promise<typeof apiTokens.$inferSelect> {
  const result = await db.insert(apiTokens).values(input).returning();
  return result[0];
}

export async function updateTokenLastUsed(db: Db, id: string): Promise<void> {
  await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, id));
}

export async function deleteTokensByPrefix(db: Db, prefix: string): Promise<{ rowCount: number }> {
  const result = await db.delete(apiTokens).where(eq(apiTokens.tokenId, prefix));
  return { rowCount: result.rowCount ?? 0 };
}

export async function updateTokenId(db: Db, id: string, tokenId: string): Promise<void> {
  await db.update(apiTokens).set({ tokenId }).where(eq(apiTokens.id, id));
}
