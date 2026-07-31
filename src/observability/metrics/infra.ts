import { Counter, Gauge } from "prom-client";
import { register } from "./register.ts";

// Auth
export const authFailuresTotal = new Counter({
  name: "auth_failures_total",
  help: "Total auth failures",
  registers: [register],
});

// Cluster Signals
export const clusterSignalErrorsTotal = new Counter({
  name: "cluster_signal_errors_total",
  help: "Total errors computing cluster signals",
  registers: [register],
});

// Build Status
export const buildStatusErrorsTotal = new Counter({
  name: "build_status_errors_total",
  help: "Total errors setting build status",
  registers: [register],
});

// Circuit Breakers
export const circuitBreakerState = new Gauge({
  name: "circuit_breaker_state",
  help: "Circuit breaker state (0=closed, 1=open, 0.5=half-open)",
  labelNames: ["name"] as const,
  registers: [register],
});

export const circuitBreakerClientErrorsTotal = new Counter({
  name: "circuit_breaker_client_errors_total",
  help: "Total client errors (4xx) not counted toward breaker threshold",
  labelNames: ["breaker"] as const,
  registers: [register],
});

export const circuitBreakerRetryableErrorsTotal = new Counter({
  name: "circuit_breaker_retryable_errors_total",
  help: "Total retryable server errors counted toward breaker threshold",
  labelNames: ["breaker"] as const,
  registers: [register],
});

// Telemetry
export const telemetryFailuresTotal = new Counter({
  name: "telemetry_failures_total",
  help: "Total telemetry DB write failures",
  registers: [register],
});

// Dead Letter Queue
export const deadLetterQueueSize = new Gauge({
  name: "dead_letter_queue_size",
  help: "Number of failed jobs in dead letter queue",
  labelNames: ["queue"],
  registers: [register],
});

export const deadLetterJobsRetriedTotal = new Counter({
  name: "dead_letter_jobs_retried_total",
  help: "Total number of jobs retried from dead letter queue",
  labelNames: ["queue"],
  registers: [register],
});

export const deadLetterJobsDiscardedTotal = new Counter({
  name: "dead_letter_jobs_discarded_total",
  help: "Total number of jobs discarded from dead letter queue",
  labelNames: ["queue"],
  registers: [register],
});

// Semaphores
export const semaphoreAvailableSlots = new Gauge({
  name: "semaphore_available_slots",
  help: "Available slots in distributed semaphore",
  labelNames: ["name"] as const,
  registers: [register],
});
