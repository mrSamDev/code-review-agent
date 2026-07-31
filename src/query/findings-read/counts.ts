import { and, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findings } from "@/memory/schema";

export async function countFindingsByRepo(db: Db, repo: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(findings)
    .where(eq(findings.repo, repo));
  return Number(row?.count ?? 0);
}

export async function countFindingsByRepoSince(db: Db, repo: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(findings)
    .where(and(eq(findings.repo, repo), gte(findings.createdAt, since)));
  return Number(row?.count ?? 0);
}
