// Integration Test: Full Review Flow
// Tests: PR webhook → review job → LLM review → comment posted

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Queue } from "bullmq";
import { sql } from "drizzle-orm";
import type { Redis } from "ioredis";
import type { Pool } from "pg";
import { getConfig } from "../../src/config.ts";
import type { DatabaseContext } from "../../src/contexts/database-context.ts";
import { createDatabaseContext } from "../../src/contexts/database-context.ts";
import type { QueueContext } from "../../src/contexts/queue-context.ts";
import { createQueueContext } from "../../src/contexts/queue-context.ts";
import type { Db } from "../../src/db/client.ts";
import { closePools, createPools } from "../../src/db/client.ts";
import { EventBuffer } from "../../src/observability/event-buffer.ts";
import { closeRedis, createQueue, createRedisConnection } from "../../src/queue/connection.ts";
import { enqueueReviewJob } from "../../src/queue/enqueue.ts";

describe("Review Flow Integration", () => {
  let db: Db;
  let redis: Redis;
  let httpPool: Pool;
  let workerPool: Pool;
  let dbCtx: DatabaseContext;
  let queueCtx: QueueContext;
  let eventBuffer: EventBuffer;

  before(async () => {
    const cfg = getConfig();
    const created = createPools(cfg);
    httpPool = created.httpPool;
    workerPool = created.workerPool;
    redis = createRedisConnection(cfg.REDIS_URL);

    const reviewQueue = createQueue("review", redis);
    const feedbackQueue = createQueue("feedback", redis);
    const consolidationQueue = createQueue("consolidation", redis);

    dbCtx = createDatabaseContext(httpPool, workerPool, redis);
    queueCtx = createQueueContext(reviewQueue, feedbackQueue, consolidationQueue);
    eventBuffer = new EventBuffer(workerPool);

    db = dbCtx.db;

    await db.execute(sql`DELETE FROM review_jobs WHERE repo = ${"test-org/test-repo"}`);
    await db.execute(sql`DELETE FROM findings WHERE repo = ${"test-org/test-repo"}`);
  });

  after(async () => {
    await closePools(httpPool, workerPool);
    await closeRedis(redis);
  });

  it("should enqueue a review job", async () => {
    const prId = Math.floor(Math.random() * 10000);
    const repo = "test-org/test-repo";
    const commitHash = `abc${Math.random().toString(16).slice(2, 8)}`;

    const result = await enqueueReviewJob(queueCtx.queue.review, redis, eventBuffer, {
      repo,
      prId: String(prId),
      commitSha: commitHash,
      authorId: "test-author",
      diffHref: "https://api.bitbucket.org/2.0/repositories/test-org/test-repo/pullrequests/1/diff",
    });

    assert.ok(result.job);

    const jobId = result.job!.id;
    if (!jobId) throw new Error("Enqueued job missing id");
    const job = await (queueCtx.queue.review as Queue).getJob(jobId);
    assert.ok(job);
    assert.strictEqual(job?.data.repo, repo);
    assert.strictEqual(job?.data.prId, String(prId));
  });

  it("should handle duplicate review jobs (idempotency)", async () => {
    const prId = Math.floor(Math.random() * 10000);
    const repo = "test-org/test-repo";
    const commitHash = `abc${Math.random().toString(16).slice(2, 8)}`;

    await enqueueReviewJob(queueCtx.queue.review, redis, eventBuffer, {
      repo,
      prId: String(prId),
      commitSha: commitHash,
      authorId: "test-author",
      diffHref: "https://api.bitbucket.org/2.0/repositories/test-org/test-repo/pullrequests/1/diff",
    });

    const result2 = await enqueueReviewJob(queueCtx.queue.review, redis, eventBuffer, {
      repo,
      prId: String(prId),
      commitSha: commitHash,
      authorId: "test-author",
      diffHref: "https://api.bitbucket.org/2.0/repositories/test-org/test-repo/pullrequests/1/diff",
    });

    assert.strictEqual(result2.isRequeue, true);
    assert.strictEqual(result2.job, null);
  });
});
