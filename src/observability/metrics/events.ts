import { Counter, Gauge, Histogram } from "prom-client";
import { register } from "./register.ts";

export const eventBufferSize = new Gauge({
  name: "event_buffer_size",
  help: "Current number of events in the event buffer",
  registers: [register],
});

export const eventFlushTotal = new Counter({
  name: "event_flush_total",
  help: "Total number of event buffer flushes",
  labelNames: ["status"] as const,
  registers: [register],
});

export const eventDroppedTotal = new Counter({
  name: "event_dropped_total",
  help: "Total number of events dropped due to buffer overflow or flush failure",
  registers: [register],
});

export const eventFlushBatchSize = new Histogram({
  name: "event_flush_batch_size",
  help: "Batch size of event buffer flushes",
  buckets: [1, 5, 10, 25, 50, 100],
  registers: [register],
});

export const eventFlushDurationMs = new Histogram({
  name: "event_flush_duration_ms",
  help: "Duration of event buffer flush in milliseconds",
  buckets: [10, 50, 100, 250, 500, 1000, 5000],
  registers: [register],
});

export const eventEmissionTotal = new Counter({
  name: "event_emission_total",
  help: "Total number of events emitted by type",
  labelNames: ["type"] as const,
  registers: [register],
});
