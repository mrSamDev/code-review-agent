// Hybrid Memory Retrieval Module
// Re-exports for convenience. Import directly from submodules for tree-shaking.

export {
  type ClusterCandidate,
  clusterRetrievedFindings,
  type FindingCluster,
  flattenClusters,
  getTopClusters,
} from "@/memory/retrieval/cluster";
export {
  collapseDuplicates,
  type DedupeCandidate,
  type DedupeResult,
  formatDedupedResults,
  getExemplars,
} from "@/memory/retrieval/dedupe";
export {
  atomHitsTotal,
  averageSimilarity,
  dedupeRatio,
  duplicateCollapseRate,
  findingsRetrievedTotal,
  type RerankingMetrics,
  type RetrievalMetrics,
  retrievalCandidatesCount,
  retrievalLatencyMs,
  retrievalParallelLatencyMs,
  ruleHitsTotal,
  summaryGenerationTotal,
  trackRerankingMetrics,
  trackRetrievalMetrics,
} from "@/memory/retrieval/instrumentation";
export {
  type RetrievalPipelineOptions,
  runRetrievalPipeline,
} from "@/memory/retrieval/pipeline";
export {
  type RankedCandidate,
  type RetrievalCandidate,
  rankCandidates,
} from "@/memory/retrieval/reranker";
export {
  type ResolutionCacheConfig,
  type ResolutionQuery,
  type ResolutionRate,
  ResolutionRateCache,
} from "@/memory/retrieval/resolution-cache";
export {
  computeJaccardSimilarity,
  computeMessageSimilarity,
  normalizeMessage,
} from "@/memory/retrieval/similarity";
export {
  type EphemeralPattern,
  formatPatternsForContext,
} from "@/memory/retrieval/summarize";
export { fetchRetrievalCandidates } from "@/memory/retrieval/tiers/index";
