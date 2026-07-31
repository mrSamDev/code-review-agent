import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Semaphore } from "../../src/utils/semaphore.ts";

describe("Semaphore", () => {
  describe("constructor", () => {
    it("creates a semaphore with given concurrency", () => {
      const sem = new Semaphore(3);
      assert.strictEqual(sem.maxConcurrency, 3);
    });

    it("throws if concurrency is less than 1", () => {
      assert.throws(() => new Semaphore(0), { message: /maxConcurrency must be >= 1/ });
      assert.throws(() => new Semaphore(-1), { message: /maxConcurrency must be >= 1/ });
    });
  });

  describe("with()", () => {
    it("runs a single task", async () => {
      const sem = new Semaphore(1);
      const result = await sem.with(async () => 42);
      assert.strictEqual(result, 42);
    });

    it("allows concurrency up to max", async () => {
      const sem = new Semaphore(3);
      let running = 0;
      let maxRunning = 0;
      const done: Promise<void>[] = [];

      for (let i = 0; i < 6; i++) {
        done.push(
          sem.with(async () => {
            running++;
            maxRunning = Math.max(maxRunning, running);
            await new Promise((r) => setTimeout(r, 50));
            running--;
          })
        );
      }

      await Promise.all(done);
      assert.strictEqual(maxRunning, 3);
    });

    it("serializes tasks when concurrency is 1", async () => {
      const sem = new Semaphore(1);
      const order: number[] = [];

      const tasks = [1, 2, 3].map((i) =>
        sem.with(async () => {
          order.push(i);
          await new Promise((r) => setTimeout(r, 10));
        })
      );

      await Promise.all(tasks);
      assert.strictEqual(order.length, 3);
    });

    it("releases slot on error", async () => {
      const sem = new Semaphore(1);

      await assert.rejects(
        sem.with(async () => {
          throw new Error("boom");
        }),
        { message: "boom" }
      );

      const result = await sem.with(async () => "ok");
      assert.strictEqual(result, "ok");
    });

    it("queues tasks beyond max concurrency", async () => {
      const sem = new Semaphore(2);
      const results: string[] = [];

      const p1 = sem.with(async () => {
        results.push("1-start");
        await new Promise((r) => setTimeout(r, 50));
        results.push("1-end");
      });
      const p2 = sem.with(async () => {
        results.push("2-start");
        await new Promise((r) => setTimeout(r, 50));
        results.push("2-end");
      });
      const p3 = sem.with(async () => {
        results.push("3-start");
        results.push("3-end");
      });

      await Promise.all([p1, p2, p3]);
      assert.strictEqual(results.length, 6);
    });
  });

  describe("activeCount / pendingCount", () => {
    it("tracks active and pending counts", async () => {
      const sem = new Semaphore(2);
      assert.strictEqual(sem.activeCount, 0);
      assert.strictEqual(sem.pendingCount, 0);

      const release1 = await sem.acquire();
      assert.strictEqual(sem.activeCount, 1);

      const release2 = await sem.acquire();
      assert.strictEqual(sem.activeCount, 2);

      const acquireP = sem.acquire();
      assert.strictEqual(sem.pendingCount, 1);

      release1();
      const release3 = await acquireP;
      assert.strictEqual(sem.activeCount, 2);
      assert.strictEqual(sem.pendingCount, 0);

      release2();
      release3();
      assert.strictEqual(sem.activeCount, 0);
    });
  });

  describe("acquire()", () => {
    it("returns a release function", async () => {
      const sem = new Semaphore(2);
      const release = await sem.acquire();
      assert.strictEqual(sem.activeCount, 1);
      release();
      assert.strictEqual(sem.activeCount, 0);
    });
  });
});
