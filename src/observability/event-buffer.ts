import { writeFile } from "node:fs/promises";
import type { Pool } from "pg";
import { createDb, type Db } from "@/db/client";
import { getLogger } from "@/observability/logger";
import {
  eventBufferSize,
  eventDroppedTotal,
  eventFlushBatchSize,
  eventFlushDurationMs,
  eventFlushTotal,
} from "@/observability/metrics";
import * as eventsQuery from "@/query/events";

const logger = getLogger();

export const BUFFER_SIZE = 50;
export const FLUSH_INTERVAL_MS = 2000;
export const MAX_BUFFER_CAPACITY = 10_000;
const MAX_RETRY_ATTEMPTS = 3;
const MAX_RETRY_BATCHES = 3;

type RuntimeEvent = Record<string, unknown>;

interface RetryBatch {
  events: RuntimeEvent[];
  attempts: number;
}

let globalBuffer: EventBuffer | null = null;

/** Initialize the global singleton buffer. Idempotent - replaces on repeat call. */
export function initGlobalBuffer(pool: Pool): void {
  globalBuffer = new EventBuffer(pool);
}

/** Get the global singleton buffer. Throws if not initialized. */
export function getGlobalBuffer(): EventBuffer {
  if (!globalBuffer) {
    throw new Error("EventBuffer not initialized. Call initGlobalBuffer(pool) first.");
  }
  return globalBuffer;
}

/** Append an event to the global buffer. */
export function bufferEvent(event: RuntimeEvent): void {
  getGlobalBuffer().emit(event);
}

/** Get current buffer size. */
export function getBufferSize(): number {
  return getGlobalBuffer().getBufferSize();
}

/** Clear the global buffer. */
export function clearBuffer(): void {
  getGlobalBuffer().clear();
}

/** Start the periodic flush timer on the global buffer. */
export function startFlushTimer(_pool?: Pool): void {
  getGlobalBuffer().start();
}

/** Stop the periodic flush timer on the global buffer. */
export function stopFlushTimer(): void {
  getGlobalBuffer().stop();
}

/** Force-flush the global buffer. */
export function flush(pool?: Pool): Promise<void> {
  return getGlobalBuffer().flush(pool);
}

export class EventBuffer {
  private buffer: RuntimeEvent[] = [];
  private retryQueue: RetryBatch[] = [];
  private isFlushing = false;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private totalDropped = 0;
  private db: Db;

  constructor(pool: Pool) {
    this.db = createDb(pool);
  }

  start(): void {
    if (this.flushTimer) return;
    this.flushTimer = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
    this.flushTimer.unref();
  }

  stop(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  emit(event: RuntimeEvent): void {
    if (this.buffer.length >= MAX_BUFFER_CAPACITY) {
      this.totalDropped++;
      eventDroppedTotal.inc();
      logger.error(
        { bufferSize: this.buffer.length, totalDropped: this.totalDropped },
        "Event buffer overflow. New event dropped"
      );
      return;
    }

    this.buffer.push(event);
    eventBufferSize.set(this.buffer.length);
  }

  async flush(_pool?: Pool): Promise<void> {
    if (this.isFlushing) return;

    const batches = this.prepareBatches();
    if (batches.length === 0) return;

    this.isFlushing = true;

    for (const batch of batches) {
      await this.processBatch(batch);
    }

    this.isFlushing = false;
  }

  private prepareBatches(): RetryBatch[] {
    const batches: RetryBatch[] = [];

    while (this.retryQueue.length > 0 && batches.length < MAX_RETRY_BATCHES) {
      batches.push(this.retryQueue.shift()!);
    }

    if (this.buffer.length > 0) {
      batches.push({ events: this.buffer.splice(0), attempts: 0 });
      eventBufferSize.set(this.buffer.length);
    }

    return batches;
  }

  private async processBatch(batch: RetryBatch): Promise<void> {
    const batchStart = performance.now();

    try {
      await eventsQuery.insertRuntimeEvents(this.db, batch.events);
      this.recordFlushSuccess(batch, batchStart);
    } catch (err) {
      this.recordFlushFailure(batch, batchStart, err as Error);
    }
  }

  private recordFlushSuccess(batch: RetryBatch, batchStart: number): void {
    eventFlushTotal.inc({ status: "success" });
    eventFlushBatchSize.observe(batch.events.length);
    eventFlushDurationMs.observe(performance.now() - batchStart);
    logger.debug({ batchSize: batch.events.length }, "Batch flushed");
  }

  private recordFlushFailure(batch: RetryBatch, batchStart: number, error: Error): void {
    eventFlushTotal.inc({ status: "failed" });
    eventFlushBatchSize.observe(batch.events.length);
    eventFlushDurationMs.observe(performance.now() - batchStart);

    if (batch.attempts < MAX_RETRY_ATTEMPTS) {
      const nextAttempt = batch.attempts + 1;
      this.retryQueue.push({ events: batch.events, attempts: nextAttempt });
      logger.warn(
        { batchSize: batch.events.length, attempts: nextAttempt, error: error.message },
        "Event flush failed. Queued for retry"
      );
      return;
    }

    eventDroppedTotal.inc({}, batch.events.length);
    logger.error({ batchSize: batch.events.length, error: error.message }, "Events dropped after max retries");
  }

  getBufferDump(): RuntimeEvent[] {
    return [...this.buffer];
  }

  getBufferSize(): number {
    return this.buffer.length;
  }

  getTotalPendingSize(): number {
    return this.buffer.length + this.retryQueue.reduce((sum, b) => sum + b.events.length, 0);
  }

  async dumpToDisk(dumpPath: string): Promise<void> {
    const allEvents = [...this.buffer, ...this.retryQueue.flatMap((b) => b.events)];
    if (allEvents.length === 0) return;
    await writeFile(dumpPath, JSON.stringify(allEvents));
  }

  clear(): void {
    if (this.isFlushing) return;
    this.buffer = [];
    this.retryQueue = [];
    eventBufferSize.set(0);
    this.totalDropped = 0;
  }
}
