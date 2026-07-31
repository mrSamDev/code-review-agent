import { after, before, describe, it } from "node:test";
import { Redis } from "ioredis";
import { RedisSemaphore } from "../../src/utils/redis-semaphore.ts";
import { startTestContainers, stopTestContainers } from "./test-helpers.ts";

describe("Crash Recovery", () => {
  let redis: Redis;

  before(async () => {
    await startTestContainers();
    redis = new Redis(process.env.REDIS_URL!);
  });

  after(async () => {
    await redis.quit();
    await stopTestContainers();
  });

  it("RedisSemaphore recovers slot after TTL expiry", async () => {
    const sem = new RedisSemaphore(redis, "test-crash", {
      maxConcurrency: 1,
      acquireTimeoutMs: 2_000,
      retryIntervalMs: 50,
      slotTtlMs: 500, // fast TTL
    });
    await sem.reset();

    const release = await sem.acquire();

    // Simulate crash: never release. Wait for TTL.
    await new Promise((r) => setTimeout(r, 600));

    // Second acquire should succeed because slot expired
    const release2 = await sem.acquire();
    await release2();

    // Now release the original to prevent unhandled rejection
    await release();
  });
});
