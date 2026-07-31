import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { asyncPool } from "../../src/utils/async-pool.ts";

describe("asyncPool", () => {
  it("processes all items", async () => {
    const results = await asyncPool([1, 2, 3], 2, async (n) => n * 2);
    assert.deepStrictEqual(results, [2, 4, 6]);
  });

  it("maintains order of results", async () => {
    const items = ["a", "b", "c", "d", "e"];
    const results = await asyncPool(items, 3, async (item) => item.toUpperCase());
    assert.deepStrictEqual(results, ["A", "B", "C", "D", "E"]);
  });

  it("handles empty array", async () => {
    const results = await asyncPool([], 2, async () => "x");
    assert.deepStrictEqual(results, []);
  });

  it("handles single item", async () => {
    const results = await asyncPool([42], 1, async (n) => n + 1);
    assert.deepStrictEqual(results, [43]);
  });

  it("propagates errors from worker fn", async () => {
    await assert.rejects(
      () =>
        asyncPool([1, 2, 3], 2, async (n) => {
          if (n === 2) throw new Error("boom");
          return n;
        }),
      /boom/
    );
  });

  it("runs at most concurrency items in parallel", async () => {
    let concurrent = 0;
    let maxConcurrent = 0;

    const results = await asyncPool([1, 2, 3, 4, 5], 2, async (n) => {
      concurrent++;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      await new Promise((r) => setTimeout(r, 10));
      concurrent--;
      return n;
    });

    assert.strictEqual(maxConcurrent, 2);
    assert.deepStrictEqual(results, [1, 2, 3, 4, 5]);
  });

  it("throws for concurrency < 1", async () => {
    await assert.rejects(() => asyncPool([1], 0, async (n) => n), /concurrency must be >= 1/);
  });

  it("passes correct index to worker fn", async () => {
    const indices: number[] = [];
    await asyncPool(["a", "b", "c"], 2, async (item, i) => {
      indices.push(i);
      return item;
    });
    assert.deepStrictEqual(indices.sort(), [0, 1, 2]);
  });

  it("handles concurrency = 1 (serial execution)", async () => {
    const order: number[] = [];
    const results = await asyncPool([1, 2, 3], 1, async (n) => {
      order.push(n);
      await new Promise((r) => setTimeout(r, 5));
      return n * 10;
    });
    assert.deepStrictEqual(order, [1, 2, 3]);
    assert.deepStrictEqual(results, [10, 20, 30]);
  });

  it("handles concurrency larger than items length", async () => {
    const results = await asyncPool([1, 2], 10, async (n) => n);
    assert.deepStrictEqual(results, [1, 2]);
  });
});
