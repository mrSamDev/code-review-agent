import type { Redis } from "ioredis";
import type { Db } from "@/db/client";
import {
  type ClusterCandidate,
  clusterRetrievedFindings,
  type FindingCluster,
} from "@/memory/retrieval/cluster";
import { collapseDuplicates } from "@/memory/retrieval/dedupe";
import {
  findingsRetrievedTotal,
  retrievalLatencyMs,
  trackRetrievalMetrics,
} from "@/memory/retrieval/instrumentation";
import {
  type RankedCandidate,
  type RetrievalCandidate,
  rankCandidates,
} from "@/memory/retrieval/reranker";
import { type EphemeralPattern, formatPatternsForContext } from "@/memory/retrieval/summarize";
import { getLogger } from "@/observability/logger";
import { getSharedEncoder } from "@/utils/tiktoken";

const logger = getLogger();


export interface RetrievalPipelineOptions {
  repo: string;
  queryPaths: string[];
  limit?: number;
  enableReranking?: boolean;
  enableClustering?: boolean;
  enableDedupe?: boolean;
  queryEmbedding?: string;
  authorId?: string | null;
}

interface RetrievalPipelineResult {
  clusters: FindingCluster[];
  patterns: EphemeralPattern[];
  contextText: string;
  metrics: {
    totalRetrieved: number;
    afterReranking: number;
    afterDedupe: number;
    clusterCount: number;
    latencyMs: number;
  };
}


async function runRerankingStep(
  db: Db,
  redis: Redis,
  candidates: RetrievalCandidate[],
  queryPaths: string[],
  enabled: boolean
): Promise<RankedCandidate[]> {
  if (!enabled) {
    return candidates as RankedCandidate[];
  }

  const ranked = await rankCandidates(db, redis, candidates, queryPaths);
  logger.debug({ count: ranked.length }, "After reranking");
  return ranked;
}

function runDedupStep(candidates: RankedCandidate[], enabled: boolean): RankedCandidate[] {
  const dedupeInput = candidates.map((c) => ({
    id: c.id,
    message: c.message,
    similarity: c.similarity,
    rank: c.rank,
    filePath: c.filePath,
    category: c.category,
    severity: c.severity,
    repo: c.repo,
    createdAt: c.createdAt,
    resolutionRate: c.resolutionRate,
    recencyScore: c.recencyScore,
    pathBoost: c.pathBoost,
  }));

  if (!enabled) {
    return candidates;
  }

  const dedupeStart = Date.now();
  const results = collapseDuplicates(dedupeInput, 0.95);
  const deduped = results.map((r) => r.exemplar);

  logger.debug(
    {
      beforeCount: dedupeInput.length,
      afterCount: deduped.length,
      latencyMs: Date.now() - dedupeStart,
    },
    "After deduplication"
  );

  return deduped;
}

function runClusteringStep(
  candidates: RankedCandidate[],
  enabled: boolean
): FindingCluster[] {
  if (!enabled) {
    return candidates.map((c) => ({
      id: c.id,
      representative: c,
      findings: [c],
      occurrenceCount: 1,
      resolutionRate: c.rank,
      category: c.category,
      severity: c.severity,
    }));
  }

  const clusterCandidates: ClusterCandidate[] = candidates.map((c) => ({
    id: c.id,
    filePath: c.filePath,
    message: c.message,
    category: c.category,
    severity: c.severity,
    rank: c.rank,
    similarity: c.similarity,
  }));

  const clusters = clusterRetrievedFindings(clusterCandidates, 10, 0.85);
  logger.debug({ clusterCount: clusters.length }, "Clustering completed");
  return clusters;
}

function runFormattingStep(clusters: FindingCluster[]): {
  patterns: EphemeralPattern[];
  contextText: string;
} {
  const patterns: EphemeralPattern[] = clusters.map((c) => ({
    findings: c.findings.map((f) => ({
      id: f.id,
      filePath: f.filePath,
      message: f.message,
      category: f.category,
      severity: f.severity,
    })),
    representative: {
      id: c.representative.id,
      filePath: c.representative.filePath,
      message: c.representative.message,
    },
    occurrenceCount: c.occurrenceCount,
    resolutionRate: c.resolutionRate,
    summary: c.summary,
  }));

  const contextText = formatPatternsForContext(patterns);

  return { patterns, contextText };
}


export async function runRetrievalPipeline(
  db: Db,
  redis: Redis,
  candidates: RetrievalCandidate[],
  options: RetrievalPipelineOptions
): Promise<RetrievalPipelineResult> {
  const startTime = Date.now();
  const { repo } = options;

  const enableReranking = options.enableReranking ?? true;
  const enableDedupe = options.enableDedupe ?? true;
  const enableClustering = options.enableClustering ?? true;

  logger.info(
    {
      repo,
      candidateCount: candidates.length,
      enableReranking,
      enableDedupe,
      enableClustering,
    },
    "Starting retrieval pipeline"
  );

  const rankedCandidates = await runRerankingStep(
    db,
    redis,
    candidates,
    options.queryPaths,
    enableReranking
  );

  const dedupedCandidates = runDedupStep(rankedCandidates, enableDedupe);
  const clusters = runClusteringStep(dedupedCandidates, enableClustering);
  const { patterns, contextText } = runFormattingStep(clusters);

  const latencyMs = Date.now() - startTime;

  const metrics = {
    totalRetrieved: candidates.length,
    afterReranking: rankedCandidates.length,
    afterDedupe: dedupedCandidates.length,
    clusterCount: clusters.length,
    latencyMs,
  };

  const encoder = getSharedEncoder();
  const tokenUsage = encoder.encode(contextText).length;

  trackRetrievalMetrics({
    findingsRetrieved: candidates.length,
    atomHits: 0,
    ruleHits: 0,
    retrievalLatencyMs: latencyMs,
    tokenUsage,
    dedupeRatio: 1 - dedupedCandidates.length / Math.max(1, candidates.length),
    summaryCount: 0,
    repo,
    source: "findings",
  });

  findingsRetrievedTotal.inc({ source: "findings" }, candidates.length);
  retrievalLatencyMs.observe({ source: "pipeline" }, latencyMs);

  logger.info(
    {
      repo,
      ...metrics,
      contextLength: contextText.length,
    },
    "Retrieval pipeline completed"
  );

  return {
    clusters,
    patterns,
    contextText,
    metrics,
  };
}
