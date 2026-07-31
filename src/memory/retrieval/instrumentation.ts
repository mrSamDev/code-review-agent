// Retrieval instrumentation — pure functions that observe centralized metrics.
// All metric definitions live in observability/metrics.ts on the shared register.
// This module only increments/observes them.

import {
  atomHitsTotal,
  averageSimilarity,
  dedupeRatio,
  findingsRetrievedTotal,
  retrievalCandidatesCount,
  retrievalLatencyMs,
  ruleHitsTotal,
  summaryGenerationTotal,
} from "@/observability/metrics";

// Re-export the centralized metrics so consumers can import from one place
export {
  atomHitsTotal,
  averageSimilarity,
  dedupeRatio,
  duplicateCollapseRate,
  findingsRetrievedTotal,
  retrievalCandidatesCount,
  retrievalLatencyMs,
  retrievalParallelLatencyMs,
  retrievalTierLatencyMs,
  ruleHitsTotal,
  summaryGenerationTotal,
} from "@/observability/metrics";

import { getLogger } from "@/observability/logger";

const logger = getLogger();

export interface RetrievalMetrics {
  findingsRetrieved: number;
  atomHits: number;
  ruleHits: number;
  retrievalLatencyMs: number;
  tokenUsage: number;
  dedupeRatio: number;
  summaryCount: number;
  repo: string;
  source: "atoms" | "findings" | "hybrid";
}

export function trackRetrievalMetrics(metrics: RetrievalMetrics): void {
  logger.debug(
    {
      repo: metrics.repo,
      findings: metrics.findingsRetrieved,
      atoms: metrics.atomHits,
      rules: metrics.ruleHits,
      latency: metrics.retrievalLatencyMs,
      tokens: metrics.tokenUsage,
      dedupeRatio: metrics.dedupeRatio,
      summaries: metrics.summaryCount,
    },
    "Retrieval metrics"
  );

  findingsRetrievedTotal.inc({ source: metrics.source }, metrics.findingsRetrieved);
  atomHitsTotal.inc({ atom_type: metrics.source }, metrics.atomHits);
  ruleHitsTotal.inc({ rule_type: "retrieval" }, metrics.ruleHits);
  dedupeRatio.observe(metrics.dedupeRatio);
  summaryGenerationTotal.inc(metrics.summaryCount);
  retrievalLatencyMs.observe({ source: metrics.source }, metrics.retrievalLatencyMs);
}

export interface RerankingMetrics {
  repo: string;
  totalCandidates: number;
  acceptedCount: number;
  dismissedCount: number;
  avgSimilarity: number;
  avgResolutionRate: number;
}

export function trackRerankingMetrics(metrics: RerankingMetrics): void {
  logger.debug(
    {
      repo: metrics.repo,
      total: metrics.totalCandidates,
      accepted: metrics.acceptedCount,
      dismissed: metrics.dismissedCount,
      avgSimilarity: metrics.avgSimilarity,
      avgResolutionRate: metrics.avgResolutionRate,
    },
    "Reranking metrics"
  );

  retrievalCandidatesCount.observe({ source: "reranking" }, metrics.totalCandidates);
  averageSimilarity.observe({ source: "reranking" }, metrics.avgSimilarity);
}
