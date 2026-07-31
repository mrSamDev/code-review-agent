import { and, eq, inArray } from "drizzle-orm";
import type { Redis } from "ioredis";

import type { Db } from "@/db/client";
import { trackRerankingMetrics } from "@/memory/retrieval/instrumentation";
import type { ResolutionQuery } from "@/memory/retrieval/resolution-cache";
import { ResolutionRateCache } from "@/memory/retrieval/resolution-cache";
import { findingOutcomes, findings } from "@/memory/schema";
import { getLogger } from "@/observability/logger";


export interface RetrievalCandidate {
  id: string;
  repo: string;
  filePath: string;
  message: string;
  category: string;
  severity: string;
  similarity: number;
  outcomeStatus?:
    | "pending"
    | "resolved"
    | "dismissed"
    | "stale"
    | "replied"
    | "inconclusive"
    | "ignored";
  resolvedAt?: Date | null;
  createdAt: Date;
}

export interface RankedCandidate extends RetrievalCandidate {
  rank: number;
  resolutionRate: number;
  recencyScore: number;
  pathBoost: number;
}


const WEIGHTS = {
  similarity: 0.6,
  resolutionRate: 0.25,
  recency: 0.15,
} as const;


async function fetchFindingsWithOutcomes(
  db: Db,
  repo: string,
  findingIds: string[]
): Promise<RetrievalCandidate[]> {
  if (findingIds.length === 0) return [];

  const rows = await db
    .select({
      id: findings.id,
      repo: findings.repo,
      filePath: findings.filePath,
      message: findings.message,
      category: findings.category,
      severity: findings.severity,
      outcomeStatus: findingOutcomes.status,
      resolvedAt: findingOutcomes.resolvedAt,
      createdAt: findings.createdAt,
    })
    .from(findings)
    .innerJoin(findingOutcomes, eq(findings.id, findingOutcomes.findingId))
    .where(and(eq(findings.repo, repo), inArray(findings.id, findingIds)));

  return rows.map(
    (row: {
      id: string;
      repo: string;
      filePath: string;
      message: string;
      category: string;
      severity: string;
      outcomeStatus: string | null | undefined;
      resolvedAt: Date | null | undefined;
      createdAt: Date;
    }) => ({
      id: row.id,
      repo: row.repo,
      filePath: row.filePath,
      message: row.message,
      category: row.category,
      severity: row.severity,
      similarity: 1.0, // will be updated by caller if from vector search
      outcomeStatus: (row.outcomeStatus ?? undefined) as
        | "pending"
        | "resolved"
        | "dismissed"
        | "stale"
        | "replied"
        | "inconclusive"
        | "ignored"
        | undefined,
      resolvedAt: row.resolvedAt,
      createdAt: row.createdAt,
    })
  );
}


/**
 * Exponential decay: 1 at 0 days, 0.5 at 7 days, ~0.25 at 14 days.
 */
function computeRecencyScore(createdAt: Date, now: Date = new Date()): number {
  const ageMs = now.getTime() - createdAt.getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);

  // Exponential decay: 1 at 0 days, 0.5 at 7 days, ~0.25 at 14 days
  return Math.exp(-0.1 * ageDays);
}

/**
 * Path-aware boost: exact file > same dir > same subsystem.
 */
export function computePathBoost(queryPaths: string[], candidatePath: string): number {
  const normalizedCandidate = candidatePath.replace(/^\//, "");
  const normalizedQuery = queryPaths.map((p) => p.replace(/^\//, ""));

  // Exact file match: +0.3
  if (normalizedQuery.includes(normalizedCandidate)) {
    return 0.3;
  }

  // Same directory: +0.2
  const candidateDir = normalizedCandidate.split("/").slice(0, -1).join("/");
  for (const qPath of normalizedQuery) {
    const qDir = qPath.split("/").slice(0, -1).join("/");
    if (candidateDir === qDir) {
      return 0.2;
    }
  }

  // Same subsystem (first 2 path components): +0.1
  const candidateSubsystem = normalizedCandidate.split("/").slice(0, 2).join("/");
  for (const qPath of normalizedQuery) {
    const qSubsystem = qPath.split("/").slice(0, 2).join("/");
    if (candidateSubsystem === qSubsystem) {
      return 0.1;
    }
  }

  return 0;
}


const logger = getLogger();

/**
 * Per-review cache prevents stale resolution rates from carrying over.
 * Redis Tier 2 (5-min TTL) still provides cross-request caching.
 */
export async function rankCandidates(
  db: Db,
  redis: Redis,
  candidates: RetrievalCandidate[],
  queryPaths: string[]
): Promise<RankedCandidate[]> {
  const startTime = Date.now();
  const now = new Date();

  // Per-review cache instance — no cross-review contamination.
  // Redis Tier 2 (5-min TTL) still provides cross-request caching.
  const cache = new ResolutionRateCache(redis);

  try {
    const resolutionQueries: ResolutionQuery[] = candidates.map((c) => ({
      repo: c.repo,
      filePath: c.filePath,
      category: c.category,
    }));

    const resolutionRates = await cache.getMany(db, resolutionQueries);

    const ranked: RankedCandidate[] = [];
    let acceptedCount = 0;
    let dismissedCount = 0;
    let totalSimilarity = 0;
    let totalResolutionRate = 0;

    for (const candidate of candidates) {
      const cacheKey = `${candidate.filePath}|${candidate.category}`;
      const resolutionData = resolutionRates.get(cacheKey);
      const resolutionRate = resolutionData?.rate ?? 0.5;

      const recencyScore = computeRecencyScore(candidate.createdAt, now);
      const pathBoost = computePathBoost(queryPaths, candidate.filePath);

      // Base rank from weighted formula
      const baseRank =
        WEIGHTS.similarity * candidate.similarity +
        WEIGHTS.resolutionRate * resolutionRate +
        WEIGHTS.recency * recencyScore;

      const rank = baseRank + pathBoost;

      // Decay dismissed findings heavily
      const finalRank = candidate.outcomeStatus === "dismissed" ? rank * 0.3 : rank;

      ranked.push({
        ...candidate,
        rank: finalRank,
        resolutionRate,
        recencyScore,
        pathBoost,
      });

      totalSimilarity += candidate.similarity;
      totalResolutionRate += resolutionRate;

      if (candidate.outcomeStatus === "dismissed") {
        dismissedCount++;
      } else {
        acceptedCount++;
      }
    }

    ranked.sort((a: RankedCandidate, b: RankedCandidate) => b.rank - a.rank);

    const latencyMs = Date.now() - startTime;
    logger.debug({ latencyMs, candidateCount: ranked.length }, "Candidates ranked");

    trackRerankingMetrics({
      repo: candidates[0]?.repo ?? "unknown",
      totalCandidates: ranked.length,
      acceptedCount,
      dismissedCount,
      avgSimilarity: ranked.length > 0 ? totalSimilarity / ranked.length : 0,
      avgResolutionRate: ranked.length > 0 ? totalResolutionRate / ranked.length : 0,
    });

    return ranked;
  } finally {
    // Always clear per-request in-memory cache between reviews
    cache.clear();
  }
}
