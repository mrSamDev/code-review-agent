import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findings } from "@/memory/schema";

export async function findNeighborsByEmbedding(
  db: Db,
  repo: string,
  category: string,
  severity: string,
  embedding: number[],
  excludeId: string,
  limit: number = 50
): Promise<Array<{ id: string; similarity: number }>> {
  const similarityExpr = sql<number>`1 - (${findings.messageEmbedding} <=> ${embedding}::vector)`;

  const rows = await db
    .select({
      id: findings.id,
      similarity: similarityExpr,
    })
    .from(findings)
    .where(
      and(
        eq(findings.repo, repo),
        eq(findings.category, category),
        eq(findings.severity, severity),
        sql`${findings.id} != ${excludeId}`
      )
    )
    .orderBy(sql`${findings.messageEmbedding} <=> ${embedding}::vector`)
    .limit(limit);

  return rows;
}

export async function findAllNeighborsByRepo(
  db: Db,
  repo: string,
  threshold: number,
  limitPerFinding: number = 50
): Promise<Array<{ findingId: string; neighborId: string; similarity: number }>> {
  const result = await db.execute(sql<{
    finding_id: string;
    neighbor_id: string;
    similarity: number;
  }>`
    SELECT
      f.id AS finding_id,
      n.id AS neighbor_id,
      1 - (f.message_embedding <=> n.message_embedding) AS similarity
    FROM findings f
    CROSS JOIN LATERAL (
      SELECT n.id, n.message_embedding
      FROM findings n
      WHERE n.repo = f.repo
        AND n.category = f.category
        AND n.severity = f.severity
        AND n.id > f.id
        AND n.message_embedding IS NOT NULL
      ORDER BY f.message_embedding <=> n.message_embedding
      LIMIT ${limitPerFinding}
    ) n
    WHERE f.repo = ${repo}
      AND f.message_embedding IS NOT NULL
      AND 1 - (f.message_embedding <=> n.message_embedding) >= ${threshold}
  `);

  return result.rows.map((r) => ({
    findingId: String(r.finding_id),
    neighborId: String(r.neighbor_id),
    similarity: Number(r.similarity),
  }));
}
