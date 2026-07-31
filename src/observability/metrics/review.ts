import { Counter, Histogram } from "prom-client";
import { register } from "./register.ts";

export const reviewJobsTotal = new Counter({
  name: "review_jobs_total",
  help: "Total number of review jobs processed",
  labelNames: ["status"] as const,
  registers: [register],
});

export const reviewCompletedTotal = new Counter({
  name: "review_completed_total",
  help: "Total number of reviews completed",
  registers: [register],
});

export const reviewEarlyExitTotal = new Counter({
  name: "review_early_exit_total",
  help: "Total number of reviews with no reviewable files",
  registers: [register],
});

export const reviewChunkErrorsTotal = new Counter({
  name: "review_chunk_errors_total",
  help: "Total review chunk errors",
  registers: [register],
});

export const stageErrorsTotal = new Counter({
  name: "stage_errors_total",
  help: "Stage semantic failures by stage name",
  labelNames: ["stage"] as const,
  registers: [register],
});

export const stageDurationMs = new Histogram({
  name: "stage_duration_ms",
  help: "Stage execution duration in milliseconds",
  labelNames: ["stage", "status"] as const,
  buckets: [100, 250, 500, 1000, 2500, 5000, 10000, 30000],
  registers: [register],
});

export const reviewCacheHitsTotal = new Counter({
  name: "review_cache_hits_total",
  help: "Review response cache hits vs misses",
  labelNames: ["result"] as const,
  registers: [register],
});
