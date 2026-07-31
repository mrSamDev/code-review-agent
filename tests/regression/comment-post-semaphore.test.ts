import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Semaphore } from "../../src/utils/semaphore.ts";

describe("comment-post semaphore regression", () => {
  it("semaphore limits concurrency to 3", async () => {
    const sem = new Semaphore(3);
    let running = 0;
    let maxRunning = 0;
    const delays: Promise<void>[] = [];

    for (let i = 0; i < 20; i++) {
      delays.push(
        sem.with(async () => {
          running++;
          if (running > maxRunning) maxRunning = running;
          await new Promise((r) => setTimeout(r, 10));
          running--;
        })
      );
    }

    await Promise.all(delays);
    assert.strictEqual(maxRunning, 3, `Expected max 3 concurrent, saw ${maxRunning}`);
  });
});
