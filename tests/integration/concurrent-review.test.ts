import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Redis } from "ioredis";
import { RedisSemaphore } from "../../src/utils/redis-semaphore.ts";
import { Semaphore } from "../../src/utils/semaphore.ts";
import { startTestContainers, stopTestContainers } from "./test-helpers.ts";

describe("Concurrent Review Handling", () => {
  let redis: Redis;

  before(async () => {
    await startTestContainers();
    redis = new Redis(process.env.REDIS_URL!);
  });

  after(async () => {
    await redis.quit();
    await stopTestContainers();
  });

  it("RedisSemaphore never exceeds maxConcurrency under load", async () => {
    const sem = new RedisSemaphore(redis, "test-concurrent", {
      maxConcurrency: 3,
      acquireTimeoutMs: 5_000,
      retryIntervalMs: 50,
      slotTtlMs: 2_000,
    });
    await sem.reset();

    let concurrent = 0;
    let maxObserved = 0;

    const tasks = Array.from({ length: 10 }, async () => {
      const release = await sem.acquire();
      concurrent++;
      maxObserved = Math.max(maxObserved, concurrent);
      await new Promise((r) => setTimeout(r, 100));
      concurrent--;
      await release();
    });

    await Promise.all(tasks);
    assert.strictEqual(maxObserved, 3, `Max observed was ${maxObserved}`);
  });

  it("local Semaphore gates comment posting to 3 concurrent", async () => {
    const sem = new Semaphore(3);
    let concurrent = 0;
    let maxObserved = 0;

    const tasks = Array.from({ length: 15 }, async () => {
      await sem.with(async () => {
        concurrent++;
        maxObserved = Math.max(maxObserved, concurrent);
        await new Promise((r) => setTimeout(r, 50));
        concurrent--;
      });
    });

    await Promise.all(tasks);
    assert.strictEqual(maxObserved, 3, `Max observed was ${maxObserved}`);
  });
});
