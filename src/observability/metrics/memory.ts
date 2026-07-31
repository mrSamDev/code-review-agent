import { Counter, Gauge, Histogram } from "prom-client";
import { register } from "./register.ts";

// Memory / Retrieval
export const retrievalLatencyMs = new Histogram({
  name: "retrieval_latency_ms",
  help: "Latency of retrieval pipeline in milliseconds",
  labelNames: ["source"] as const,
  buckets: [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500],
  registers: [register],
});

export const retrievalParallelLatencyMs = new Histogram({
  name: "retrieval_parallel_latency_ms",
  help: "Parallel tier retrieval latency in milliseconds",
  labelNames: ["source"] as const,
  buckets: [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500],
  registers: [register],
});

export const retrievalTierLatencyMs = new Histogram({
  name: "retrieval_tier_latency_ms",
  help: "Per-tier retrieval latency in milliseconds",
  labelNames: ["tier"] as const,
  buckets: [1, 5, 10, 25, 50, 100, 250, 500],
  registers: [register],
});

export const retrievalAtomCount = new Histogram({
  name: "retrieval_atom_count",
  help: "Number of atoms retrieved per review",
  buckets: [0, 5, 10, 20, 30, 50, 100],
  registers: [register],
});

export const retrievalCandidatesCount = new Histogram({
  name: "retrieval_candidates_count",
  help: "Number of candidates retrieved before deduplication",
  labelNames: ["source"] as const,
  buckets: [0, 5, 10, 20, 30, 40, 50, 100, 200],
  registers: [register],
});

export const memoryContextTokens = new Histogram({
  name: "memory_context_tokens",
  help: "Token count of assembled memory context",
  buckets: [500, 1000, 2000, 3000, 4000, 5000],
  registers: [register],
});

export const tokenBudgetRejectedTotal = new Counter({
  name: "token_budget_rejected_total",
  help: "Total items rejected by token budget",
  registers: [register],
});

export const tokenBudgetUtilization = new Histogram({
  name: "token_budget_utilization",
  help: "Percentage of token budget actually used",
  buckets: [0.1, 0.3, 0.5, 0.7, 0.8, 0.9, 0.95, 1.0],
  registers: [register],
});

export const findingsRetrievedTotal = new Counter({
  name: "findings_retrieved_total",
  help: "Total number of findings retrieved",
  labelNames: ["source"] as const,
  registers: [register],
});

export const atomHitsTotal = new Counter({
  name: "atom_hits_total",
  help: "Total atom hits (active and shadow)",
  labelNames: ["atom_type"] as const,
  registers: [register],
});

export const ruleHitsTotal = new Counter({
  name: "rule_hits_total",
  help: "Total rule hits",
  labelNames: ["rule_type"] as const,
  registers: [register],
});

export const dedupeRatio = new Histogram({
  name: "retrieval_dedupe_ratio",
  help: "Ratio of duplicates collapsed during retrieval",
  buckets: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
  registers: [register],
});

export const duplicateCollapseRate = new Histogram({
  name: "duplicate_collapse_rate",
  help: "Rate of duplicates collapsed during retrieval",
  buckets: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
  registers: [register],
});

export const averageSimilarity = new Histogram({
  name: "retrieval_average_similarity",
  help: "Average similarity score of retrieved items",
  labelNames: ["source"] as const,
  buckets: [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1],
  registers: [register],
});

export const summaryGenerationTotal = new Counter({
  name: "summary_generation_total",
  help: "Total number of ephemeral summaries generated",
  registers: [register],
});

// Embedding Cache
export const embeddingCacheHitsTotal = new Counter({
  name: "embedding_cache_hits_total",
  help: "Embedding cache hits by tier",
  labelNames: ["tier"] as const,
  registers: [register],
});

// Consolidation
export const lastConsolidationRun = new Gauge({
  name: "last_consolidation_run_timestamp",
  help: "Timestamp of last consolidation run",
  registers: [register],
});

export const consolidationFindingsCappedTotal = new Counter({
  name: "consolidation_findings_capped_total",
  help: "Number of times consolidation was capped due to excessive findings",
  registers: [register],
});

export const consolidationDuration = new Histogram({
  name: "consolidation_duration_seconds",
  help: "Duration of consolidation runs",
  buckets: [10, 30, 60, 120, 300, 600, 1800],
  labelNames: ["status"] as const,
  registers: [register],
});
