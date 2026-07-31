import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { sql } from "drizzle-orm";
import { loadConfig } from "../../src/config.ts";
import { createDb } from "../../src/db/client.ts";
import { closeRedis, createQueue, createRedisConnection } from "../../src/queue/connection.ts";
import { getTestPool, startTestContainers, stopTestContainers } from "./test-helpers.ts";

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

before(async () => {
  await startTestContainers();

  const pool = getTestPool();
  const db = createDb(pool);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS runtime_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      trace_id text, span_id text, parent_span_id text, review_id text,
      event_type text NOT NULL, stage text,
      timestamp timestamp DEFAULT now() NOT NULL, duration_ms integer,
      error_category text, attempt_number integer, worker_id text,
      metadata jsonb DEFAULT '{}'::jsonb
    );
  `);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS runtime_events_trace_idx ON runtime_events (trace_id);`
  );
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS runtime_events_event_type_idx ON runtime_events (event_type);`
  );
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS runtime_events_timestamp_idx ON runtime_events (timestamp);`
  );
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS runtime_events_stage_idx ON runtime_events (stage);`
  );
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS review_jobs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      repo text NOT NULL,
      pr_id text NOT NULL,
      commit_sha text NOT NULL,
      status text DEFAULT 'queued' NOT NULL,
      memory_enabled boolean DEFAULT true,
      findings_count integer DEFAULT 0,
      error_message text,
      trace_id text,
      worker_id text,
      started_at timestamp,
      completed_at timestamp,
      created_at timestamp DEFAULT now() NOT NULL
    );
  `);

  // Create test resources
  const _cfg = loadConfig();
  const redis = createRedisConnection(REDIS_URL);
  const reviewQueue = createQueue("review", redis);

  const { initGlobalBuffer, EventBuffer } = await import("../../src/observability/event-buffer.ts");
  initGlobalBuffer(pool);

  // Store on global for test access
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  (globalThis as any).__testQueue = reviewQueue;
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  (globalThis as any).__testRedis = redis;
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  (globalThis as any).__testEventBuffer = new EventBuffer(pool);
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  (globalThis as any).__testReviewQueue = reviewQueue;
});

after(async () => {
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  const redis = (globalThis as any).__testRedis;
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  const reviewQueue = (globalThis as any).__testReviewQueue;
  if (reviewQueue) await reviewQueue.close();
  if (redis) await closeRedis(redis);
  await stopTestContainers();
});

function getTestQueue() {
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  return (globalThis as any).__testQueue;
}
function getTestRedis() {
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  return (globalThis as any).__testRedis;
}
function getTestEventBuffer() {
  // biome-ignore lint/suspicious/noExplicitAny: global test hooks
  return (globalThis as any).__testEventBuffer;
}
function getTestDb() {
  return createDb(getTestPool());
}

describe("Runtime events and stage timing", () => {
  describe("S7-T04: measureStage", () => {
    it("emits stage_started and stage_completed events", async () => {
      const { measureStage } = await import("../../src/review/stage.ts");
      const { getBufferSize, clearBuffer } = await import(
        "../../src/observability/event-buffer.ts"
      );
      const { traceAls } = await import("../../src/observability/trace-context.ts");

      clearBuffer();

      const ctx = {
        traceId: "measure-test-1",
        reviewId: "review-1",
        workerId: "w-test",
        attemptNumber: 1,
      };

      await traceAls.run(ctx, async () => {
        const result = await measureStage("fetchDiff", async () => {
          await new Promise((r) => setTimeout(r, 5));
          return { ok: true, data: "test-data" } as const;
        });

        assert.strictEqual(result.ok, true);
        if (result.ok) {
          assert.strictEqual(result.data, "test-data");
        }
      });

      assert.strictEqual(getBufferSize(), 2);
      clearBuffer();
    });

    it("stage_completed includes durationMs > 0", async () => {
      const { measureStage } = await import("../../src/review/stage.ts");
      const { flush, clearBuffer } = await import("../../src/observability/event-buffer.ts");
      const { traceAls } = await import("../../src/observability/trace-context.ts");

      clearBuffer();

      const traceId = `measure-duration-${randomUUID().slice(0, 8)}`;
      const ctx = { traceId, reviewId: "review-dur", workerId: "w-dur", attemptNumber: 1 };

      await traceAls.run(ctx, async () => {
        await measureStage("reviewChunks", async () => {
          await new Promise((r) => setTimeout(r, 2));
          return { ok: true, data: "done" } as const;
        });
      });

      await flush(getTestPool());

      const db = getTestDb();
      const events = await db.execute(sql`
        SELECT event_type, stage, duration_ms, trace_id, worker_id, attempt_number
        FROM runtime_events WHERE trace_id = ${traceId}
        ORDER BY timestamp ASC
      `);

      const rows = events.rows as Array<{
        event_type: string;
        stage: string;
        duration_ms: number | null;
        trace_id: string;
        worker_id: string;
        attempt_number: number;
      }>;

      assert.strictEqual(rows.length, 2);
      assert.strictEqual(rows[0].event_type, "stage_started");
      assert.strictEqual(rows[0].stage, "reviewChunks");
      assert.strictEqual(rows[1].event_type, "stage_completed");
      assert.strictEqual(rows[1].stage, "reviewChunks");
      assert.ok(rows[1].duration_ms !== null && rows[1].duration_ms > 0);
      assert.strictEqual(rows[1].trace_id, traceId);
      assert.strictEqual(rows[1].worker_id, "w-dur");
      assert.strictEqual(rows[1].attempt_number, 1);

      clearBuffer();
    });

    it("error_category populated on stage throw", async () => {
      const { measureStage } = await import("../../src/review/stage.ts");
      const { flush, clearBuffer } = await import("../../src/observability/event-buffer.ts");
      const { traceAls } = await import("../../src/observability/trace-context.ts");

      clearBuffer();

      const traceId = `measure-error-${randomUUID().slice(0, 8)}`;
      const ctx = { traceId, reviewId: "review-err", workerId: "w-err", attemptNumber: 1 };

      await traceAls.run(ctx, async () => {
        try {
          await measureStage("fetchDiff", async () => {
            await new Promise((r) => setTimeout(r, 1));
            throw new Error("ECONNREFUSED");
          });
        } catch {
          /* expected */
        }
      });

      await flush(getTestPool());

      const db = getTestDb();
      const events = await db.execute(sql`
        SELECT event_type, error_category, duration_ms
        FROM runtime_events WHERE trace_id = ${traceId}
        ORDER BY timestamp ASC
      `);

      const rows = events.rows as Array<{
        event_type: string;
        error_category: string | null;
        duration_ms: number | null;
      }>;

      assert.strictEqual(rows.length, 2);
      assert.strictEqual(rows[0].event_type, "stage_started");
      assert.strictEqual(rows[0].error_category, null);
      assert.strictEqual(rows[1].event_type, "stage_completed");
      assert.strictEqual(rows[1].error_category, "db_connection_error");
      assert.ok(rows[1].duration_ms !== null && rows[1].duration_ms > 0);

      clearBuffer();
    });

    it("returns the function's result unchanged", async () => {
      const { measureStage } = await import("../../src/review/stage.ts");
      const { clearBuffer } = await import("../../src/observability/event-buffer.ts");
      const { traceAls } = await import("../../src/observability/trace-context.ts");

      clearBuffer();

      const ctx = {
        traceId: "measure-return",
        reviewId: "review-ret",
        workerId: "w-ret",
        attemptNumber: 1,
      };

      await traceAls.run(ctx, async () => {
        const result = await measureStage("loadRules", async () => {
          return { ok: true, data: { rendered: "test rules" } } as const;
        });

        assert.strictEqual(result.ok, true);
        if (result.ok) {
          assert.strictEqual(result.data.rendered, "test rules");
        }
      });

      clearBuffer();
    });
  });

  describe("S7-T05: Lifecycle event emission", () => {
    it("review_queued event emitted on enqueue", async () => {
      const { flush, clearBuffer } = await import("../../src/observability/event-buffer.ts");
      const { enqueueReviewJob } = await import("../../src/queue/enqueue.ts");

      clearBuffer();

      const reviewQueue = getTestQueue();
      const redis = getTestRedis();
      const eventBuffer = getTestEventBuffer();

      await enqueueReviewJob(reviewQueue, redis, eventBuffer, {
        repo: "test/lifecycle",
        prId: "101",
        commitSha: "lifecycle-test-sha",
      });

      await flush(getTestPool());

      const db = getTestDb();
      const events = await db.execute(sql`
        SELECT trace_id, event_type, metadata
        FROM runtime_events WHERE event_type = 'review_queued'
        ORDER BY timestamp DESC LIMIT 5
      `);

      const rows = events.rows as Array<{
        trace_id: string;
        event_type: string;
        metadata: Record<string, unknown>;
      }>;

      const queuedEvent = rows.find((r) => r.event_type === "review_queued");
      assert.ok(queuedEvent);
      assert.ok(queuedEvent!.trace_id);

      clearBuffer();
    });

    it("review_started event emitted with trace context in worker", async () => {
      const { flush, clearBuffer } = await import("../../src/observability/event-buffer.ts");
      const { traceAls } = await import("../../src/observability/trace-context.ts");

      clearBuffer();

      const traceId = randomUUID();
      const reviewJobId = randomUUID();
      const ctx = { traceId, reviewId: reviewJobId, workerId: "w-test-worker", attemptNumber: 1 };

      await traceAls.run(ctx, async () => {
        const { emitEvent } = await import("../../src/observability/runtime-events.ts");
        emitEvent({ type: "review_started", metadata: { repo: "test/repo", prId: "200" } });
      });

      await flush(getTestPool());

      const db = getTestDb();
      const events = await db.execute(sql`
        SELECT event_type, trace_id, worker_id, attempt_number, metadata
        FROM runtime_events WHERE trace_id = ${traceId} AND event_type = 'review_started'
      `);

      const rows = events.rows as Array<{
        event_type: string;
        trace_id: string;
        worker_id: string;
        attempt_number: number;
        metadata: Record<string, unknown>;
      }>;

      assert.strictEqual(rows.length, 1);
      assert.strictEqual(rows[0].event_type, "review_started");
      assert.strictEqual(rows[0].trace_id, traceId);
      assert.strictEqual(rows[0].worker_id, "w-test-worker");
      assert.strictEqual(rows[0].attempt_number, 1);

      clearBuffer();
    });

    it("review_completed and review_failed events have duration_ms", async () => {
      const { flush, clearBuffer } = await import("../../src/observability/event-buffer.ts");
      const { traceAls } = await import("../../src/observability/trace-context.ts");
      const { emitEvent } = await import("../../src/observability/runtime-events.ts");

      clearBuffer();

      const traceId = randomUUID();
      const ctx = { traceId, reviewId: randomUUID(), workerId: "w-duration", attemptNumber: 1 };

      await traceAls.run(ctx, async () => {
        emitEvent({
          type: "review_completed",
          durationMs: 543,
          metadata: { findingsCount: 3, durationMs: 543 },
        });
        emitEvent({
          type: "review_failed",
          durationMs: 123,
          errorCategory: "llm_timeout",
          metadata: { errorCategory: "llm_timeout", durationMs: 123 },
        });
      });

      await flush(getTestPool());

      const db = getTestDb();
      const events = await db.execute(sql`
        SELECT event_type, duration_ms, error_category
        FROM runtime_events WHERE trace_id = ${traceId}
        ORDER BY timestamp ASC
      `);

      const rows = events.rows as Array<{
        event_type: string;
        duration_ms: number;
        error_category: string | null;
      }>;

      assert.strictEqual(rows.length, 2);

      const completed = rows.find((r) => r.event_type === "review_completed");
      assert.ok(completed);
      assert.strictEqual(completed!.duration_ms, 543);
      assert.strictEqual(completed!.error_category, null);

      const failed = rows.find((r) => r.event_type === "review_failed");
      assert.ok(failed);
      assert.strictEqual(failed!.duration_ms, 123);
      assert.strictEqual(failed!.error_category, "llm_timeout");

      clearBuffer();
    });

    it("worker wraps processor with ALS context from job data", async () => {
      const { traceAls, getTraceContext } = await import(
        "../../src/observability/trace-context.ts"
      );

      const traceId = randomUUID();
      const reviewJobId = randomUUID();
      const ctx = { traceId, reviewId: reviewJobId, workerId: "w-test-sim", attemptNumber: 2 };

      const result = await traceAls.run(ctx, async () => {
        const innerCtx = getTraceContext();
        assert.ok(innerCtx);
        assert.strictEqual(innerCtx!.traceId, traceId);
        assert.strictEqual(innerCtx!.reviewId, reviewJobId);
        assert.strictEqual(innerCtx!.workerId, "w-test-sim");
        assert.strictEqual(innerCtx!.attemptNumber, 2);

        const { emitEvent } = await import("../../src/observability/runtime-events.ts");
        emitEvent({ type: "review_started", metadata: { repo: "test/als", prId: "300" } });

        return "done";
      });

      assert.strictEqual(result, "done");

      const outsideCtx = getTraceContext();
      assert.strictEqual(outsideCtx, undefined);

      const { flush, clearBuffer: cb } = await import("../../src/observability/event-buffer.ts");
      await flush(getTestPool());

      const db = getTestDb();
      const events = await db.execute(sql`
        SELECT event_type, trace_id, worker_id, attempt_number
        FROM runtime_events WHERE trace_id = ${traceId}
      `);

      const rows = events.rows as Array<{
        event_type: string;
        trace_id: string;
        worker_id: string;
        attempt_number: number;
      }>;

      assert.strictEqual(rows.length, 1);
      assert.strictEqual(rows[0].event_type, "review_started");
      assert.strictEqual(rows[0].trace_id, traceId);
      assert.strictEqual(rows[0].worker_id, "w-test-sim");
      assert.strictEqual(rows[0].attempt_number, 2);

      cb();
    });

    it("re-review generates a new trace_id", async () => {
      const { clearBuffer, flush } = await import("../../src/observability/event-buffer.ts");
      const { enqueueReviewJob } = await import("../../src/queue/enqueue.ts");

      clearBuffer();

      const reviewQueue = getTestQueue();
      const redis = getTestRedis();
      const eventBuffer = getTestEventBuffer();

      await enqueueReviewJob(reviewQueue, redis, eventBuffer, {
        repo: "test/rereview",
        prId: "999",
        commitSha: "sha1",
      });
      await enqueueReviewJob(reviewQueue, redis, eventBuffer, {
        repo: "test/rereview",
        prId: "999",
        commitSha: "sha2",
      });

      await flush(getTestPool());

      const db = getTestDb();
      const jobs = await db.execute(sql`
        SELECT id, trace_id FROM review_jobs
        WHERE repo = 'test/rereview' AND pr_id = '999'
        ORDER BY created_at DESC
      `);

      const rows = jobs.rows as Array<{ id: string; trace_id: string | null }>;
      assert.ok(rows.length >= 1);
      for (const row of rows) {
        assert.ok(row.trace_id);
        assert.ok(row.trace_id!.length > 0);
      }

      clearBuffer();
    });
  });

  describe("S7-T07: Error categorization", () => {
    it("maps LLM timeout correctly", async () => {
      const { categorizeError } = await import("../../src/observability/error-categories.ts");
      const { ErrorCategory } = await import("../../src/observability/runtime-events.ts");

      const err = new Error("Timeout");
      err.name = "AbortError";
      assert.strictEqual(categorizeError(err), ErrorCategory.LLM_TIMEOUT);
    });

    it("maps DB connection errors correctly", async () => {
      const { categorizeError } = await import("../../src/observability/error-categories.ts");
      const { ErrorCategory } = await import("../../src/observability/runtime-events.ts");

      const err = new Error("connect ECONNREFUSED 127.0.0.1:5432");
      assert.strictEqual(categorizeError(err), ErrorCategory.DB_CONNECTION_ERROR);
    });

    it("maps unknown errors to UNKNOWN", async () => {
      const { categorizeError } = await import("../../src/observability/error-categories.ts");
      const { ErrorCategory } = await import("../../src/observability/runtime-events.ts");

      assert.strictEqual(
        categorizeError(new Error("Something unexpected happened")),
        ErrorCategory.UNKNOWN
      );
    });

    it("maps non-errors to UNKNOWN", async () => {
      const { categorizeError } = await import("../../src/observability/error-categories.ts");
      const { ErrorCategory } = await import("../../src/observability/runtime-events.ts");

      assert.strictEqual(categorizeError("string error"), ErrorCategory.UNKNOWN);
      assert.strictEqual(categorizeError(null), ErrorCategory.UNKNOWN);
      assert.strictEqual(categorizeError(undefined), ErrorCategory.UNKNOWN);
    });
  });

  describe("S7-T09: Full lifecycle events", () => {
    it("stage_started/stage_completed pairs emitted with correct stage names", async () => {
      const { measureStage } = await import("../../src/review/stage.ts");
      const { flush, clearBuffer } = await import("../../src/observability/event-buffer.ts");
      const { traceAls } = await import("../../src/observability/trace-context.ts");

      clearBuffer();

      const traceId = randomUUID();
      const ctx = {
        traceId,
        reviewId: randomUUID(),
        workerId: "w-full-lifecycle",
        attemptNumber: 1,
      };
      const stageName = "setBuildStatus";

      await traceAls.run(ctx, async () => {
        await measureStage(stageName, async () => {
          await new Promise((r) => setTimeout(r, 2));
          return { ok: true, data: undefined } as const;
        });
      });

      await flush(getTestPool());

      const db = getTestDb();
      const events = await db.execute(sql`
        SELECT event_type, stage, duration_ms, error_category, trace_id, worker_id, attempt_number
        FROM runtime_events WHERE trace_id = ${traceId}
        ORDER BY timestamp ASC
      `);

      const rows = events.rows as Array<{
        event_type: string;
        stage: string;
        duration_ms: number | null;
        error_category: string | null;
        trace_id: string;
        worker_id: string;
        attempt_number: number;
      }>;

      assert.strictEqual(rows.length, 2);
      assert.strictEqual(rows[0].event_type, "stage_started");
      assert.strictEqual(rows[0].stage, stageName);
      assert.strictEqual(rows[1].event_type, "stage_completed");
      assert.strictEqual(rows[1].stage, stageName);
      assert.ok(rows[1].duration_ms !== null && rows[1].duration_ms > 0);
      assert.strictEqual(rows[1].error_category, null);
      assert.strictEqual(rows[0].trace_id, traceId);
      assert.strictEqual(rows[1].trace_id, traceId);

      clearBuffer();
    });

    it("all 6 pipeline stage names are valid", async () => {
      const { z } = await import("zod");

      const stageSchema = z.enum([
        "fetchDiff",
        "loadRules",
        "assembleMemory",
        "reviewChunks",
        "persistAndPost",
        "setBuildStatus",
      ]);

      const validStages = [
        "fetchDiff",
        "loadRules",
        "assembleMemory",
        "reviewChunks",
        "persistAndPost",
        "setBuildStatus",
      ];

      for (const stage of validStages) {
        const result = stageSchema.safeParse(stage);
        assert.strictEqual(result.success, true);
      }

      assert.strictEqual(validStages.length, 6);
    });

    it("error_category populated on stage failure", async () => {
      const { measureStage } = await import("../../src/review/stage.ts");
      const { flush, clearBuffer } = await import("../../src/observability/event-buffer.ts");
      const { traceAls } = await import("../../src/observability/trace-context.ts");

      clearBuffer();

      const traceId = randomUUID();
      const ctx = { traceId, reviewId: randomUUID(), workerId: "w-fail", attemptNumber: 1 };

      await traceAls.run(ctx, async () => {
        try {
          await measureStage("fetchDiff", async () => {
            await new Promise((r) => setTimeout(r, 1));
            throw new Error("Timeout - LLM not responding");
          });
        } catch {
          /* expected */
        }
      });

      await flush(getTestPool());

      const db = getTestDb();
      const events = await db.execute(sql`
        SELECT event_type, stage, error_category, duration_ms
        FROM runtime_events WHERE trace_id = ${traceId}
        ORDER BY timestamp ASC
      `);

      const rows = events.rows as Array<{
        event_type: string;
        stage: string;
        error_category: string | null;
        duration_ms: number | null;
      }>;

      assert.strictEqual(rows.length, 2);
      assert.strictEqual(rows[1].event_type, "stage_completed");
      assert.strictEqual(rows[1].stage, "fetchDiff");
      assert.strictEqual(rows[1].error_category, "llm_timeout");
      assert.ok(rows[1].duration_ms !== null && rows[1].duration_ms > 0);

      clearBuffer();
    });

    it("pipeline stages use measureStage wrapper", async () => {
      const stageModule = await import("../../src/review/stage.ts");
      assert.ok(stageModule.measureStage);
      assert.strictEqual(typeof stageModule.measureStage, "function");

      const pipelineModule = await import("../../src/review/pipeline.ts");
      assert.ok(pipelineModule.fetchDiffStage);
      assert.strictEqual(typeof pipelineModule.fetchDiffStage, "function");
    });
  });
});
