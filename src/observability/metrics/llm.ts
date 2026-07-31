import { Counter, Gauge, Histogram } from "prom-client";
import { register } from "./register.ts";

export const llmLatencyMs = new Histogram({
  name: "llm_latency_ms",
  help: "LLM call latency by provider and model",
  labelNames: ["provider", "model"] as const,
  buckets: [50, 100, 250, 500, 1000, 2500, 5000, 10000],
  registers: [register],
});

export const llmCostTotal = new Counter({
  name: "llm_cost_total_usd",
  help: "Total LLM cost in USD (per 1M token pricing)",
  labelNames: ["model", "provider"] as const,
  registers: [register],
});

export const failoverActivationsTotal = new Counter({
  name: "llm_failover_activations_total",
  help: "Total number of LLM failover switches (primary to fallback)",
  registers: [register],
});

export const failoverState = new Gauge({
  name: "llm_failover_state",
  help: "Current failover state (0=primary, 1=fallback)",
  labelNames: ["provider"] as const,
  registers: [register],
});

export const failoverMutexWaitMs = new Histogram({
  name: "kavalx_failover_mutex_wait_ms",
  help: "Time spent waiting for FailoverProvider mutex",
  buckets: [0, 1, 5, 10, 25, 50, 100, 250, 500],
  registers: [register],
});
