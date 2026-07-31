import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  retrievalParallelLatencyMs,
  retrievalTierLatencyMs,
} from "@/memory/retrieval/instrumentation";
import type { RetrievalPipelineOptions } from "@/memory/retrieval/pipeline";
import type { RetrievalCandidate } from "@/memory/retrieval/reranker";
import { getLogger } from "@/observability/logger";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function getThirtyDaysAgo(): Date {
  return new Date(Date.now() - THIRTY_DAYS_MS);
}


type DbRow = Record<string, unknown>;

export function mapRowToCandidate(row: DbRow, defaultSimilarity: number): RetrievalCandidate {
  return {
    id: row.id as string,
    repo: row.repo as string,
    filePath: row.filePath as string,
    message: row.message as string,
    category: row.category as string,
    severity: row.severity as string,
    similarity: Number(row.similarity) || defaultSimilarity,
    outcomeStatus: (row.outcomeStatus as RetrievalCandidate["outcomeStatus"]) ?? undefined,
    resolvedAt: row.resolvedAt as Date | null | undefined,
    createdAt: row.createdAt as Date,
  };
}


export async function fetchTier0Atoms(
  db: Db,
  options: RetrievalPipelineOptions
): Promise<RetrievalCandidate[]> {
  const { repo, queryEmbedding, limit = 50 } = options;
  if (!queryEmbedding) return [];

  const start = Date.now();
  try {
    const rows = await db.execute(sql`
      SELECT
        id,
        repo,
        scope_value as "filePath",
        lesson as message,
        COALESCE(category, 'pattern') as category,
        'suggestion' as severity,
        created_at as "createdAt",
        1 - (lesson_embedding <=> ${queryEmbedding}::vector) as similarity
      FROM memory_atoms
      WHERE repo = ${repo}
        AND lesson_embedding IS NOT NULL
        AND status = 'active'
        AND 1 - (lesson_embedding <=> ${queryEmbedding}::vector) > 0.5
      ORDER BY lesson_embedding <=> ${queryEmbedding}::vector
      LIMIT ${limit}
    `);

    return rows.rows.map((row: DbRow) => ({
      id: row.id as string,
      repo: row.repo as string,
      filePath: ((row.filePath ?? row.scope_value) as string) ?? "unknown",
      message: (row.lesson ?? row.message) as string,
      category: (row.category as string) ?? "pattern",
      severity: "suggestion",
      similarity: Number(row.similarity) || 0.55,
      outcomeStatus: undefined,
      resolvedAt: null,
      createdAt: row.createdAt as Date,
    }));
  } finally {
    retrievalTierLatencyMs.observe({ tier: "tier0_atoms" }, Date.now() - start);
  }
}


export async function fetchTier1(
  db: Db,
  options: RetrievalPipelineOptions
): Promise<RetrievalCandidate[]> {
  const { repo, queryEmbedding, limit = 50 } = options;
  if (!queryEmbedding) return [];

  const start = Date.now();
  try {
    const thirtyDaysAgo = getThirtyDaysAgo();

    const rows = await db.execute(sql`
      SELECT
        f.id,
        f.repo,
        f."filePath",
        f.message,
        f.category,
        f.severity,
        f."createdAt",
        fo.status as "outcomeStatus",
        fo."resolvedAt",
        1 - (f."messageEmbedding" <=> ${queryEmbedding}::vector) as similarity
      FROM findings f
      LEFT JOIN finding_outcomes fo ON f.id = fo."findingId"
      WHERE f.repo = ${repo}
        AND f.created_at >= ${thirtyDaysAgo}
        AND f.message_embedding IS NOT NULL
        AND 1 - (f.message_embedding <=> ${queryEmbedding}::vector) > 0.5
      ORDER BY f.message_embedding <=> ${queryEmbedding}::vector
      LIMIT ${limit}
    `);

    return rows.rows.map((row) => mapRowToCandidate(row, 0.5));
  } finally {
    retrievalTierLatencyMs.observe({ tier: "tier1_vector" }, Date.now() - start);
  }
}

// Previously: path-based, directory-based, severity-based, recent findings.
// Simplified to vector-first retrieval (tier0 atoms + tier1 findings).


const logger = getLogger();

export async function fetchRetrievalCandidates(
  db: Db,
  options: RetrievalPipelineOptions
): Promise<RetrievalCandidate[]> {
  const startTime = Date.now();

  const [tier0, tier1] = await Promise.allSettled([
    fetchTier0Atoms(db, options).catch(() => [] as RetrievalCandidate[]),
    fetchTier1(db, options).catch(() => [] as RetrievalCandidate[]),
  ]);

  const tier0Results = tier0.status === "fulfilled" ? tier0.value : [];
  const tier1Results = tier1.status === "fulfilled" ? tier1.value : [];

  const seen = new Map<string, RetrievalCandidate>();

  for (const candidate of tier0Results) {
    seen.set(candidate.id, candidate);
  }
  for (const candidate of tier1Results) {
    const existing = seen.get(candidate.id);
    if (existing) {
      if (candidate.similarity > existing.similarity) {
        seen.set(candidate.id, candidate);
      }
    } else {
      seen.set(candidate.id, candidate);
    }
  }

  const merged = Array.from(seen.values());
  merged.sort((a, b) => b.similarity - a.similarity);
  const limit = options.limit ?? 50;
  const results = merged.slice(0, limit);

  logger.debug(
    {
      repo: options.repo,
      tierCounts: [tier0Results.length, tier1Results.length],
      mergedCount: merged.length,
      returnedCount: results.length,
      parallelLatencyMs: Date.now() - startTime,
    },
    "Parallel tier retrieval completed"
  );

  retrievalParallelLatencyMs.observe({ source: "parallel" }, Date.now() - startTime);

  return results;
}
