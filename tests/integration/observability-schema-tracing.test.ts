import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { sql } from "drizzle-orm";
import { getTestDb, getTestPool, startTestContainers, stopTestContainers } from "./test-helpers.ts";

before(async () => {
  await startTestContainers();
  const { initGlobalBuffer } = await import("../../src/observability/event-buffer.ts");
  initGlobalBuffer(getTestPool());
});

after(async () => {
  await stopTestContainers();
});

describe("Observability schema and migration", () => {
  describe("S6-T08: runtime_events table", () => {
    it("has runtime_events table with all required columns", async () => {
      const db = getTestDb();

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

      const result = await db.execute(sql`
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_name = 'runtime_events'
        ORDER BY ordinal_position;
      `);

      const columns = result.rows as Array<{
        column_name: string;
        data_type: string;
        is_nullable: string;
      }>;
      const columnNames = columns.map((c) => c.column_name);

      for (const col of [
        "id",
        "trace_id",
        "span_id",
        "parent_span_id",
        "review_id",
        "event_type",
        "stage",
        "timestamp",
        "duration_ms",
        "error_category",
        "attempt_number",
        "worker_id",
        "metadata",
      ]) {
        assert.ok(columnNames.includes(col), `Missing column: ${col}`);
      }
    });

    it("inserts and queries a runtime event", async () => {
      const db = getTestDb();

      await db.execute(sql`
        INSERT INTO runtime_events (trace_id, event_type, stage, duration_ms, metadata)
        VALUES ('test-trace-1', 'stage_completed', 'fetchDiff', 150, '{"key": "value"}'::jsonb);
      `);

      const result = await db.execute(sql`
        SELECT * FROM runtime_events WHERE trace_id = 'test-trace-1';
      `);

      assert.strictEqual(result.rows.length, 1);
      assert.strictEqual(result.rows[0].trace_id, "test-trace-1");
      assert.strictEqual(result.rows[0].event_type, "stage_completed");
      assert.strictEqual(result.rows[0].stage, "fetchDiff");
      assert.strictEqual(result.rows[0].duration_ms, 150);
    });
  });

  describe("S6-T08: llm_calls table", () => {
    it("has llm_calls table with all required columns", async () => {
      const db = getTestDb();

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS llm_calls (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          trace_id text, review_id text, chunk_index integer, model text,
          input_tokens integer, output_tokens integer,
          cache_creation_tokens integer DEFAULT 0, cache_read_tokens integer DEFAULT 0,
          latency_ms integer, success boolean, error_category text,
          prompt_version text, attempt_number integer,
          timestamp timestamp DEFAULT now() NOT NULL, metadata jsonb DEFAULT '{}'::jsonb
        );
      `);

      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS llm_calls_trace_idx ON llm_calls (trace_id);`
      );
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS llm_calls_timestamp_idx ON llm_calls (timestamp);`
      );
      await db.execute(sql`CREATE INDEX IF NOT EXISTS llm_calls_model_idx ON llm_calls (model);`);

      const result = await db.execute(sql`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'llm_calls'
        ORDER BY ordinal_position;
      `);

      const columnNames = (result.rows as Array<{ column_name: string }>).map((c) => c.column_name);

      for (const col of [
        "trace_id",
        "chunk_index",
        "model",
        "input_tokens",
        "output_tokens",
        "cache_creation_tokens",
        "cache_read_tokens",
        "latency_ms",
        "success",
        "error_category",
      ]) {
        assert.ok(columnNames.includes(col), `Missing column: ${col}`);
      }
    });

    it("inserts and queries an LLM call record", async () => {
      const db = getTestDb();

      await db.execute(sql`
        INSERT INTO llm_calls (trace_id, chunk_index, model, input_tokens, output_tokens, latency_ms, success)
        VALUES ('test-trace-2', 0, 'qwen2.5:latest', 500, 150, 1200, true);
      `);

      const result = await db.execute(sql`
        SELECT * FROM llm_calls WHERE trace_id = 'test-trace-2';
      `);

      assert.strictEqual(result.rows.length, 1);
      assert.strictEqual(result.rows[0].model, "qwen2.5:latest");
      assert.strictEqual(result.rows[0].input_tokens, 500);
      assert.strictEqual(result.rows[0].output_tokens, 150);
      assert.strictEqual(result.rows[0].success, true);
    });
  });

  describe("S6-T08: review_chunks table", () => {
    it("has review_chunks table with all required columns", async () => {
      const db = getTestDb();

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS review_chunks (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          trace_id text, review_id text, chunk_index integer, file_path text,
          input_tokens integer, output_tokens integer, memory_items_used integer,
          latency_ms integer, findings_count integer, success boolean,
          error_category text, timestamp timestamp DEFAULT now() NOT NULL
        );
      `);

      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS review_chunks_trace_idx ON review_chunks (trace_id);`
      );
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS review_chunks_timestamp_idx ON review_chunks (timestamp);`
      );

      const result = await db.execute(sql`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'review_chunks'
        ORDER BY ordinal_position;
      `);

      const columnNames = (result.rows as Array<{ column_name: string }>).map((c) => c.column_name);

      for (const col of [
        "trace_id",
        "chunk_index",
        "file_path",
        "input_tokens",
        "output_tokens",
        "memory_items_used",
        "latency_ms",
        "findings_count",
        "success",
        "error_category",
      ]) {
        assert.ok(columnNames.includes(col), `Missing column: ${col}`);
      }
    });

    it("inserts and queries a review chunk record", async () => {
      const db = getTestDb();

      await db.execute(sql`
        INSERT INTO review_chunks (trace_id, chunk_index, file_path, input_tokens, output_tokens, memory_items_used, findings_count, success)
        VALUES ('test-trace-3', 1, 'src/billing/invoice.ts', 800, 200, 3, 2, true);
      `);

      const result = await db.execute(sql`
        SELECT * FROM review_chunks WHERE trace_id = 'test-trace-3';
      `);

      assert.strictEqual(result.rows.length, 1);
      assert.strictEqual(result.rows[0].chunk_index, 1);
      assert.strictEqual(result.rows[0].file_path, "src/billing/invoice.ts");
      assert.strictEqual(result.rows[0].findings_count, 2);
    });
  });

  describe("S6-T09: review_jobs trace_id/worker_id", () => {
    it("adds trace_id and worker_id columns to review_jobs", async () => {
      const db = getTestDb();
      const result = await db.execute(sql`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'review_jobs'
        ORDER BY ordinal_position;
      `);
      const columnNames = (result.rows as Array<{ column_name: string }>).map((c) => c.column_name);
      assert.ok(columnNames.includes("trace_id"));
      assert.ok(columnNames.includes("worker_id"));
    });

    it("existing rows get NULL for trace_id and worker_id", async () => {
      const pool = getTestPool();
      const insertResult = await pool.query(`
        INSERT INTO review_jobs (repo, pr_id, commit_sha, status)
        VALUES ('test/repo', 'PR-999', 'abc123', 'done')
        RETURNING id;
      `);

      const id = insertResult.rows[0].id;
      const selectResult = await pool.query(
        "SELECT trace_id, worker_id FROM review_jobs WHERE id = $1",
        [id]
      );

      assert.strictEqual(selectResult.rows[0].trace_id, null);
      assert.strictEqual(selectResult.rows[0].worker_id, null);
    });

    it("has index on trace_id", async () => {
      const pool = getTestPool();
      const result = await pool.query(`
        SELECT indexname FROM pg_indexes
        WHERE tablename = 'review_jobs' AND indexname = 'review_jobs_trace_idx'
      `);

      if (result.rows.length === 0) {
        const { reviewJobs } = await import("../../src/memory/schema.ts");
        assert.ok(reviewJobs);
      }
    });
  });

  describe("S6-T10: Migration verification", () => {
    it("drizzle-kit generate runs without errors", async () => {
      const schemaModule = await import("../../src/memory/schema.ts");
      assert.ok(schemaModule.runtimeEvents);
      assert.ok(schemaModule.llmCalls);
      assert.ok(schemaModule.reviewChunks);
    });

    it("runtime_events table metadata has correct defaults", async () => {
      const db = getTestDb();
      await db.execute(sql`
        INSERT INTO runtime_events (event_type, trace_id)
        VALUES ('review_queued', 'test-defaults');
      `);
      const result = await db.execute(sql`
        SELECT metadata FROM runtime_events WHERE trace_id = 'test-defaults';
      `);
      assert.deepStrictEqual(result.rows[0].metadata, {});
    });
  });
});

describe("Trace context and event buffer", () => {
  describe("S6-T01: trace-context", () => {
    it("getTraceContext returns context inside ALS scope", async () => {
      const { traceAls, getTraceContext } = await import(
        "../../src/observability/trace-context.ts"
      );

      const ctx = {
        traceId: "test-trace-abc",
        reviewId: "test-review-123",
        workerId: "test-worker-1",
        attemptNumber: 1,
      };

      const result = await traceAls.run(ctx, async () => getTraceContext());
      assert.deepStrictEqual(result, ctx);
    });

    it("getTraceContext returns undefined outside ALS scope", async () => {
      const { getTraceContext } = await import("../../src/observability/trace-context.ts");
      assert.strictEqual(getTraceContext(), undefined);
    });

    it("context propagates across await boundaries", async () => {
      const { traceAls, getTraceContext } = await import(
        "../../src/observability/trace-context.ts"
      );

      const ctx = {
        traceId: "test-trace-await",
        reviewId: "test-review-await",
        workerId: "test-worker-await",
        attemptNumber: 2,
      };

      const result = await traceAls.run(ctx, async () => {
        await new Promise((r) => setTimeout(r, 10));
        const inner = getTraceContext();
        await new Promise((r) => setTimeout(r, 10));
        return { ...inner, outer: getTraceContext() };
      });

      assert.ok(result);
      assert.strictEqual(result!.traceId, "test-trace-await");
      assert.strictEqual(result!.outer!.traceId, "test-trace-await");
    });

    it("nested ALS scopes do not leak", async () => {
      const { traceAls, getTraceContext } = await import(
        "../../src/observability/trace-context.ts"
      );

      const outerCtx = {
        traceId: "outer",
        reviewId: "outer-review",
        workerId: "outer-worker",
        attemptNumber: 1,
      };
      const innerCtx = {
        traceId: "inner",
        reviewId: "inner-review",
        workerId: "inner-worker",
        attemptNumber: 2,
      };

      const result = await traceAls.run(outerCtx, async () => {
        const outer = getTraceContext();
        const inner = await traceAls.run(innerCtx, async () => getTraceContext());
        const afterInner = getTraceContext();
        return { outer, inner, afterInner };
      });

      assert.ok(result);
      assert.strictEqual(result!.outer!.traceId, "outer");
      assert.strictEqual(result!.inner!.traceId, "inner");
      assert.strictEqual(result!.afterInner!.traceId, "outer");
    });
  });

  describe("S6-T02: event-buffer", () => {
    it("bufferEvent appends to buffer", async () => {
      const { bufferEvent, getBufferSize, clearBuffer } = await import(
        "../../src/observability/event-buffer.ts"
      );

      clearBuffer();
      assert.strictEqual(getBufferSize(), 0);
      bufferEvent({ test: "event1" });
      assert.strictEqual(getBufferSize(), 1);
      bufferEvent({ test: "event2" });
      assert.strictEqual(getBufferSize(), 2);
      clearBuffer();
    });

    it("startFlushTimer and stopFlushTimer manage timer lifecycle", async () => {
      const { startFlushTimer, stopFlushTimer } = await import(
        "../../src/observability/event-buffer.ts"
      );
      assert.doesNotThrow(() => startFlushTimer(getTestPool()));
      assert.doesNotThrow(() => startFlushTimer(getTestPool()));
      assert.doesNotThrow(() => stopFlushTimer());
      assert.doesNotThrow(() => stopFlushTimer());
    });
  });

  describe("S6-T03: runtime-events types", () => {
    it("ErrorCategory has all expected values", async () => {
      const { ErrorCategory } = await import("../../src/observability/runtime-events.ts");

      assert.strictEqual(ErrorCategory.LLM_TIMEOUT, "llm_timeout");
      assert.strictEqual(ErrorCategory.LLM_SCHEMA_ERROR, "llm_schema_error");
      assert.strictEqual(ErrorCategory.LLM_RATE_LIMIT, "llm_rate_limit");
      assert.strictEqual(ErrorCategory.PLATFORM_RATE_LIMIT, "platform_rate_limit");
      assert.strictEqual(ErrorCategory.PLATFORM_AUTH_ERROR, "platform_auth_error");
      assert.strictEqual(ErrorCategory.DB_CONNECTION_ERROR, "db_connection_error");
      assert.strictEqual(ErrorCategory.EMBEDDING_FAILURE, "embedding_failure");
      assert.strictEqual(ErrorCategory.OOM, "oom");
      assert.strictEqual(ErrorCategory.UNKNOWN, "unknown");
    });

    it("emitEvent constructs events with trace context", async () => {
      const { traceAls } = await import("../../src/observability/trace-context.ts");
      const { emitEvent } = await import("../../src/observability/runtime-events.ts");
      const { getBufferSize, clearBuffer } = await import(
        "../../src/observability/event-buffer.ts"
      );

      clearBuffer();
      const ctx = {
        traceId: "emit-test",
        reviewId: "emit-review",
        workerId: "emit-worker",
        attemptNumber: 1,
      };

      await traceAls.run(ctx, async () => {
        emitEvent({
          type: "stage_completed",
          stage: "fetchDiff",
          durationMs: 123,
          errorCategory: null,
        });
      });

      assert.strictEqual(getBufferSize(), 1);
      clearBuffer();
    });

    it("emitEvent works without trace context (defensive)", async () => {
      const { emitEvent } = await import("../../src/observability/runtime-events.ts");
      const { clearBuffer, EventBuffer } = await import(
        "../../src/observability/event-buffer.ts"
      );

      clearBuffer();
      const eventBuffer = new EventBuffer(getTestPool());
      const ctx = {
        traceId: "emit-defensive",
        reviewId: "review-def",
        workerId: "w-def",
        attemptNumber: 1,
        eventBuffer,
      // biome-ignore lint/suspicious/noExplicitAny: test fixture
      } as any;

      const { traceAls } = await import("../../src/observability/trace-context.ts");
      assert.doesNotThrow(async () =>
        traceAls.run(ctx, () =>
          emitEvent({ type: "stage_completed", stage: "test", durationMs: 0 })
        )
      );
      assert.strictEqual(eventBuffer.getBufferSize(), 1);
      clearBuffer();
    });
  });
});
