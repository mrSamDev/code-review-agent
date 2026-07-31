import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Redis } from "ioredis";
import type { Pool } from "pg";
import type { DatabaseContext } from "../../src/contexts/database-context.ts";
import { createDatabaseContext } from "../../src/contexts/database-context.ts";
import type { LLMContext } from "../../src/contexts/llm-context.ts";
import type { PlatformContext } from "../../src/contexts/platform-context.ts";
import { closePools, createPools } from "../../src/db/client.ts";
import { LLMClient } from "../../src/lib/llm/client.ts";
import { runReview } from "../../src/review/orchestrator.ts";
import { RedisSemaphore } from "../../src/utils/redis-semaphore.ts";
import { Semaphore } from "../../src/utils/semaphore.ts";
import { createMockLLMProvider, createMockPlatformClient, sampleDiff } from "./mocks.ts";
import { getTestPool, startTestContainers, stopTestContainers } from "./test-helpers.ts";

describe("Full Review Flow", () => {
  let dbCtx: DatabaseContext;
  let redis: Redis;
  let httpPool: Pool;
  let workerPool: Pool;
  const repo = "test-org/test-repo";

  before(async () => {
    await startTestContainers();
    const cfg = { DATABASE_URL: process.env.DATABASE_URL! };
    const pools = createPools(cfg);
    httpPool = pools.httpPool;
    workerPool = pools.workerPool;
    redis = new Redis(process.env.REDIS_URL!);
    dbCtx = createDatabaseContext(httpPool, workerPool, redis);
  });

  after(async () => {
    await redis.quit();
    await closePools(httpPool, workerPool);
    await stopTestContainers();
  });

  async function cleanDb() {
    const db = getTestPool();
    await db.query(`DELETE FROM findings WHERE repo = $1`, [repo]);
    await db.query(`DELETE FROM review_jobs WHERE repo = $1`, [repo]);
  }

  function buildContext(diff: string): { llmCtx: LLMContext; platformCtx: PlatformContext } {
    const mockLLM = createMockLLMProvider();
    const mockPlatform = createMockPlatformClient(diff);
    const llmCtx: LLMContext = {
      llm: new LLMClient(mockLLM),
      semaphore: new RedisSemaphore(redis, "test-llm", { maxConcurrency: 3 }),
    };
    const platformCtx: PlatformContext = {
      platform: mockPlatform,
      commentPostSemaphore: new Semaphore(3),
    };
    return { llmCtx, platformCtx };
  }

  it("completes review end-to-end with mock LLM and Bitbucket", async () => {
    await cleanDb();
    const prId = Math.floor(Math.random() * 1_000_000);
    const commitHash = `abc${Math.random().toString(16).slice(2, 8)}`;
    const { llmCtx, platformCtx } = buildContext(sampleDiff);

    const result = await runReview(dbCtx, llmCtx, platformCtx, {
      prId,
      repo,
      authorAccountId: "test-author",
      authorName: "Test Author",
      diffHref: "https://api.bitbucket.org/2.0/repositories/test-org/test-repo/pullrequests/1/diff",
      commitHash,
      eventKey: "pr:opened",
    });

    assert.strictEqual(result.prId, prId);
    assert.strictEqual(result.totalChunks, 1);
    assert.strictEqual(result.chunkErrors, 0);
    assert.ok(result.comments.length > 0);

    const db = getTestPool();
    const findingsRes = await db.query("SELECT * FROM findings WHERE repo = $1 AND pr_id = $2", [
      repo,
      String(prId),
    ]);
    assert.strictEqual(findingsRes.rows.length, result.comments.length);

    const jobsRes = await db.query("SELECT * FROM review_jobs WHERE repo = $1 AND pr_id = $2", [
      repo,
      String(prId),
    ]);
    assert.strictEqual(jobsRes.rows.length, 1);
    assert.strictEqual(jobsRes.rows[0].status, "done");
  });

  it("handles no reviewable files (json only diff)", async () => {
    await cleanDb();
    const prId = Math.floor(Math.random() * 1_000_000);
    const commitHash = `abc${Math.random().toString(16).slice(2, 8)}`;
    const { llmCtx, platformCtx } = buildContext(
      `diff --git a/package.json b/package.json\nindex e69de29..d46e8f3 100644\n--- a/package.json\n+++ b/package.json\n@@ -0,0 +1,3 @@\n+{\n+  "name": "test"\n+}\n`
    );

    const result = await runReview(dbCtx, llmCtx, platformCtx, {
      prId,
      repo,
      authorAccountId: "test-author",
      authorName: "Test Author",
      diffHref: "https://api.bitbucket.org/2.0/repositories/test-org/test-repo/pullrequests/1/diff",
      commitHash,
      eventKey: "pr:opened",
    });

    assert.strictEqual(result.totalChunks, 1);
    assert.strictEqual(result.reviewedChunks, 0);
    assert.deepStrictEqual(result.skippedFiles, ["package.json"]);
  });
});
