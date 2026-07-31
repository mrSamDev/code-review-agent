import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import type { Db } from "@/db/client";
import { createChildLogger } from "@/observability/logger";
import { authFailuresTotal } from "@/observability/metrics";
import * as tokensQuery from "@/query/tokens";

const logger = createChildLogger({ component: "auth" });

export interface AuthContext {
  username: string;
  scope: string;
}

export async function resolveBearerToken(db: Db, authHeader?: string): Promise<AuthContext | null> {
  if (!authHeader?.startsWith("Bearer ")) {
    authFailuresTotal.inc();
    return null;
  }

  const rawToken = authHeader.slice(7);
  const tokenId = createHash("sha256").update(rawToken).digest("hex");

  const row = await tokensQuery.selectTokenByTokenId(db, tokenId);
  if (row) {
    await tokensQuery.updateTokenLastUsed(db, row.id);
    return { username: row.username, scope: row.scope };
  }

  const legacyRows = await tokensQuery.selectLegacyTokens(db);
  for (const legacyRow of legacyRows) {
    let match = false;

    if (legacyRow.tokenHash.includes(":")) {
      const [salt, expectedHash] = legacyRow.tokenHash.split(":");
      const hmacComputed = createHmac("sha256", salt).update(rawToken).digest("hex");
      try {
        match = timingSafeEqual(Buffer.from(hmacComputed), Buffer.from(expectedHash));
      } catch {
        match = false;
      }
    }

    if (match) {
      try {
        await tokensQuery.updateTokenId(db, legacyRow.id, tokenId);
      } catch (err) {
        logger.warn(
          { err: (err as Error).message, tokenRowId: legacyRow.id },
          "Failed to backfill legacy token ID"
        );
      }
      await tokensQuery.updateTokenLastUsed(db, legacyRow.id);
      return { username: legacyRow.username, scope: legacyRow.scope };
    }
  }

  authFailuresTotal.inc();
  return null;
}

export async function requireAuth(db: Db, authHeader?: string): Promise<AuthContext> {
  const context = await resolveBearerToken(db, authHeader);
  if (!context) {
    const err = Object.assign(new Error("Invalid or missing authentication token"), {
      statusCode: 401,
    });
    throw err;
  }
  return context;
}
