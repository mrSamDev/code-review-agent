// Metric definitions grouped by domain.
// Import directly from submodules for tree-shaking.
// Barrel re-exports for backward compatibility.

export {
  dbPoolConnections,
  dbPoolWaiting,
} from "@/observability/metrics/database";
export {
  eventBufferSize,
  eventDroppedTotal,
  eventEmissionTotal,
  eventFlushBatchSize,
  eventFlushDurationMs,
  eventFlushTotal,
} from "@/observability/metrics/events";
export {
  authFailuresTotal,
  buildStatusErrorsTotal,
  circuitBreakerClientErrorsTotal,
  circuitBreakerRetryableErrorsTotal,
  circuitBreakerState,
  clusterSignalErrorsTotal,
  deadLetterJobsDiscardedTotal,
  deadLetterJobsRetriedTotal,
  deadLetterQueueSize,
  semaphoreAvailableSlots,
  telemetryFailuresTotal,
} from "@/observability/metrics/infra";
export {
  failoverActivationsTotal,
  failoverMutexWaitMs,
  failoverState,
  llmCostTotal,
  llmLatencyMs,
} from "@/observability/metrics/llm";
export {
  atomHitsTotal,
  averageSimilarity,
  consolidationDuration,
  consolidationFindingsCappedTotal,
  dedupeRatio,
  duplicateCollapseRate,
  embeddingCacheHitsTotal,
  findingsRetrievedTotal,
  lastConsolidationRun,
  memoryContextTokens,
  retrievalAtomCount,
  retrievalCandidatesCount,
  retrievalLatencyMs,
  retrievalParallelLatencyMs,
  retrievalTierLatencyMs,
  ruleHitsTotal,
  summaryGenerationTotal,
  tokenBudgetRejectedTotal,
  tokenBudgetUtilization,
} from "@/observability/metrics/memory";
export { getMetrics, getRegister } from "@/observability/metrics/register";
export {
  reviewCacheHitsTotal,
  reviewChunkErrorsTotal,
  reviewCompletedTotal,
  reviewEarlyExitTotal,
  reviewJobsTotal,
  stageDurationMs,
  stageErrorsTotal,
} from "@/observability/metrics/review";
export {
  findingsByOutcome,
  findingsPostedTotal,
  rulesLoadErrorsTotal,
  rulesLoadedTotal,
  rulesRenderedTokens,
} from "@/observability/metrics/rules-findings";
