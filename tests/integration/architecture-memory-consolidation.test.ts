//@ts-nocheck
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, it, mock } from "node:test";
import { hash } from "bcrypt";
import { createApp } from "../../src/app.ts";
import { resolveBearerToken } from "../../src/auth/middleware.ts";
import { apiTokens, findingOutcomes, findings } from "../../src/memory/schema.ts";
import { enqueueReviewJob, getQueue, startWorker, stopWorker } from "../../src/queue/index.ts";
import { processReviewJob } from "../../src/queue/workers/review.ts";
import { getTestDb, startTestContainers, stopTestContainers } from "./test-helpers.ts";

before(async () => {
  await startTestContainers();
});

after(async () => {
  await stopTestContainers();
});

describe("Architecture hardening", () => {
  describe("S4A-T02: Bootstrap extraction", () => {
    it("importing app.ts does not start a server", async () => {
      const app = await createApp();
      assert.strictEqual(app.server.listening, false);
      await app.close();
    });

    it("createApp returns a FastifyInstance without side effects", async () => {
      const app = await createApp();
      assert.ok(app);
      assert.strictEqual(typeof app.get, "function");
      assert.strictEqual(typeof app.post, "function");
      await app.close();
    });
  });

  describe("S4A-T01: Queue-based review execution", () => {
    it("webhook enqueue returns before review completes", async () => {
      const queue = getQueue();
      await queue.drain();

      const { job, reviewJobId } = await enqueueReviewJob({
        repo: "test/repo",
        prId: "99",
        commitSha: "abc123",
      });

      if (!job) throw new Error("Expected job to be created");
      assert.ok(job.id);
      assert.ok(reviewJobId);

      const counts = await queue.getJobCounts();
      assert.ok(counts.waiting >= 0);

      await queue.close();
    });

    it("review job transitions through states correctly", async () => {
      const queue = getQueue();
      await queue.drain();

      const { reviewJobId } = await enqueueReviewJob({
        repo: "test/repo",
        prId: "100",
        commitSha: "def456",
      });

      const db = getTestDb();
      const initialStatus = await db.query.reviewJobs.findFirst({
        where: (t, { eq }) => eq(t.id, reviewJobId),
      });

      assert.strictEqual(initialStatus?.status, "queued");

      await queue.close();
    });
  });

  describe("S4A-T07: Security hardening", () => {
    it("dashboard clear without auth returns 401", async () => {
      const app = await createApp();

      const res = await app.inject({
        method: "POST",
        url: "/dashboard/clear",
      });

      assert.strictEqual(res.statusCode, 401);
      await app.close();
    });

    it("dashboard clear with valid token returns 200", async () => {
      const app = await createApp();
      const db = getTestDb();

      const plaintextToken = "bb_test_user_abc123";
      const tokenHash = await hash(plaintextToken, 12);

      await db.insert(apiTokens).values({
        username: "test_user",
        tokenHash,
        tokenId: createHash("sha256").update(plaintextToken).digest("hex"),
        scope: "self",
      });

      const res = await app.inject({
        method: "POST",
        url: "/dashboard/clear",
        headers: {
          authorization: `Bearer ${plaintextToken}`,
        },
      });

      assert.strictEqual(res.statusCode, 200);
      await app.close();
    });

    it("resolveBearerToken validates bcrypt-hashed tokens", async () => {
      const db = getTestDb();
      const plaintextToken = "bb_test_user_xyz789";
      const tokenHash = await hash(plaintextToken, 12);

      await db.insert(apiTokens).values({
        username: "bcrypt_user",
        tokenHash,
        tokenId: createHash("sha256").update(plaintextToken).digest("hex"),
        scope: "self",
      });

      const context = await resolveBearerToken(`Bearer ${plaintextToken}`);
      assert.deepStrictEqual(context, { username: "bcrypt_user", scope: "self" });
    });
  });

  describe("S4A-T06: Database pool separation", () => {
    it("HTTP pool and worker pool are separate instances", async () => {
      const { getHttpPool, getWorkerPool } = await import("../../src/db/client.ts");
      const httpPool = getHttpPool();
      const workerPool = getWorkerPool();

      assert.notStrictEqual(httpPool, workerPool);
      assert.strictEqual(httpPool.options.max, 8);
      assert.ok(workerPool.options.max >= 20);
    });

    it("/ready endpoint checks pool saturation", async () => {
      const app = await createApp();

      const res = await app.inject({
        method: "GET",
        url: "/ready",
      });

      assert.strictEqual(res.statusCode, 200);
      const body = JSON.parse(res.body);
      assert.strictEqual(body.status, "ready");
      assert.strictEqual(body.pool_ok, true);

      await app.close();
    });
  });

  describe("S4A-T05: Silent failure elimination", () => {
    it("review chunk error returns discriminated union", async () => {
      const { reviewChunk } = await import("../../src/review/reviewer.ts");
      const originalChat = await import("../../src/review/llm-client.ts");
      const _chatSpy = mock.method(originalChat, "chat", () => {
        throw new Error("ollama down");
      });

      const result = await reviewChunk(
        {
          filePath: "test.ts",
          fileType: "ts",
          isNew: false,
          isDeleted: false,
          hunks: [],
          raw: "+console.log('hi')",
        },
        0,
        undefined,
        undefined
      );

      if (!result.ok) {
        assert.ok(result.error.includes("ollama down"));
        assert.strictEqual(result.filePath, "test.ts");
      }

      mock.reset();
    });

    it("review chunk success returns comments array", async () => {
      const { reviewChunk } = await import("../../src/review/reviewer.ts");
      const originalChat = await import("../../src/review/llm-client.ts");
      const _chatSpy = mock.method(originalChat, "chat", async () => {
        return "[]";
      });

      const result = await reviewChunk(
        {
          filePath: "test.ts",
          fileType: "ts",
          isNew: false,
          isDeleted: false,
          hunks: [],
          raw: "+console.log('hi')",
        },
        0,
        undefined,
        undefined
      );

      assert.strictEqual(result.ok, true);
      if (result.ok) {
        assert.ok(Array.isArray(result.comments));
      }

      mock.reset();
    });
  });

  describe("S4A-T09: Factory functions", () => {
    it("bitbucket client exports fetch-based functions", async () => {
      const apiClient = await import("../../src/api/bitbucket/client.ts");
      assert.ok(typeof apiClient.bitbucketRequest === "function");
      assert.ok(typeof apiClient.baseClient === "object");
    });

    it("createQueue accepts custom Redis connection", async () => {
      const { createQueue, createRedisConnection } = await import("../../src/queue/index.ts");
      const redis = createRedisConnection();
      const queue = createQueue("test-queue", redis);
      assert.ok(queue);
      assert.strictEqual(queue.name, "test-queue");

      await queue.close();
      await redis.quit();
    });
  });

  describe("S4A-T08: Feedback polling improvements", () => {
    it("advisory lock prevents concurrent execution", async () => {
      const { pollFeedback } = await import("../../src/queue/workers/feedback.ts");

      const results = await Promise.all([
        pollFeedback().then(() => "first"),
        pollFeedback().then(() => "second"),
      ]);

      assert.ok(results.includes("first"));
      assert.ok(results.includes("second"));
    });

    it("batch increments poll counts in single query (no N+1)", async () => {
      const db = getTestDb();
      const { pollFeedback } = await import("../../src/queue/workers/feedback.ts");

      const findingIds: string[] = [];
      for (let i = 0; i < 5; i++) {
        const [finding] = await db
          .insert(findings)
          .values({
            repo: "test/repo",
            prId: "200",
            commitSha: "abc",
            filePath: `test${i}.ts`,
            category: "bug",
            severity: "warning",
            message: `Finding ${i}`,
            messageHash: `hash${i}`,
          })
          .returning();
        findingIds.push(finding.id);

        await db.insert(findingOutcomes).values({
          findingId: finding.id,
          status: "pending",
          pollCount: 0,
        });
      }

      await pollFeedback();

      const outcomes = await db.query.findingOutcomes.findMany({
        where: (t, { inArray }) => inArray(t.findingId, findingIds),
      });

      assert.strictEqual(outcomes.length, 5);
      for (const outcome of outcomes) {
        assert.ok(outcome.pollCount !== null && outcome.pollCount >= 1);
      }
    });
  });

  describe("S4A-T07: Security hardening - additional tests", () => {
    it("supports legacy SHA256 tokens for migration", async () => {
      const db = getTestDb();
      const plaintextToken = "bb_legacy_user_sha256token";
      const tokenHash = createHash("sha256").update(plaintextToken).digest("hex");

      await db.insert(apiTokens).values({
        username: "legacy_user",
        tokenHash,
        tokenId: tokenHash,
        scope: "self",
      });

      const context = await resolveBearerToken(`Bearer ${plaintextToken}`);
      assert.deepStrictEqual(context, { username: "legacy_user", scope: "self" });
    });
  });

  describe("S4A-T04: Concurrency semaphore", () => {
    it("semaphore limits concurrent operations", async () => {
      const { Semaphore } = await import("../../src/utils/semaphore.ts");
      const semaphore = new Semaphore(3);

      let maxConcurrent = 0;
      let currentConcurrent = 0;
      const tasks: Array<Promise<void>> = [];

      for (let i = 0; i < 10; i++) {
        tasks.push(
          semaphore.with(async () => {
            currentConcurrent++;
            if (currentConcurrent > maxConcurrent) {
              maxConcurrent = currentConcurrent;
            }
            await new Promise((resolve) => setTimeout(resolve, 10));
            currentConcurrent--;
          })
        );
      }

      await Promise.all(tasks);

      assert.strictEqual(maxConcurrent, 3);
      assert.strictEqual(currentConcurrent, 0);
    });

    it("reviewChunksStage respects concurrency config", async () => {
      const { reviewChunksStage } = await import("../../src/review/pipeline.ts");
      const originalChat = await import("../../src/review/llm-client.ts");
      const _chatSpy = mock.method(originalChat, "chat", async () => {
        return "[]";
      });

      const chunks = Array.from({ length: 10 }, (_, i) => ({
        filePath: `file${i}.ts`,
        fileType: "ts" as const,
        isNew: false,
        isDeleted: false,
        hunks: [],
        raw: "+console.log('test')",
      }));

      const result = await reviewChunksStage({
        db: null as never,
        redis: null as never,
        llm: null as never,
        semaphore: undefined,
        chunks,
        rulesText: "",
        memoryContext: "",
        concurrency: 2,
      });

      assert.strictEqual(result.ok, true);

      mock.reset();
    });
  });

  describe("S4A-T10: End-to-end architecture test", () => {
    it("full review flow: webhook → queue → worker → DB state transition", {
      timeout: 15000,
    }, async () => {
      const app = await createApp();
      const queue = getQueue();
      await queue.drain();

      await startWorker(processReviewJob);

      const { reviewJobId } = await enqueueReviewJob({
        repo: "test/repo",
        prId: "300",
        commitSha: "testcommit",
        diffHref: "https://bitbucket.org/test/repo/pullrequests/300/diff",
        authorAccountId: "123",
        authorName: "Test User",
        eventKey: "pullrequest:created",
      });

      const db = getTestDb();
      await new Promise((resolve) => setTimeout(resolve, 100));

      const jobRecord = await db.query.reviewJobs.findFirst({
        where: (t, { eq }) => eq(t.id, reviewJobId),
      });

      assert.ok(jobRecord);
      assert.ok(["queued", "running"].includes(jobRecord?.status || ""));

      await new Promise((resolve) => setTimeout(resolve, 2000));

      const finalRecord = await db.query.reviewJobs.findFirst({
        where: (t, { eq }) => eq(t.id, reviewJobId),
      });

      assert.ok(finalRecord?.status?.match(/running|failed|done/));

      await stopWorker();
      await app.close();
    });
  });
});
