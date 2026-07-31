import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CircuitBreaker } from "../../src/utils/circuit-breaker.ts";

describe("CircuitBreaker", () => {
  it("resolves when the wrapped function succeeds", async () => {
    const cb = new CircuitBreaker("ok", {
      resetTimeout: 50,
      rollingCountTimeout: 100,
      volumeThreshold: 2,
    });
    const result = await cb.call(async () => "ok");
    assert.equal(result, "ok");
    assert.equal(cb.closed, true);
  });

  it("opens after enough failures in the rolling window", async () => {
    const cb = new CircuitBreaker("fail", {
      errorThresholdPercentage: 50,
      volumeThreshold: 2,
      resetTimeout: 50,
      rollingCountTimeout: 100,
    });
    const fail = async () => {
      throw new Error("timeout");
    };

    await assert.rejects(() => cb.call(fail));
    await assert.rejects(() => cb.call(fail));

    assert.equal(cb.opened, true);
  });

  it("transitions to half-open after reset timeout", async () => {
    const cb = new CircuitBreaker("half", {
      errorThresholdPercentage: 50,
      volumeThreshold: 2,
      resetTimeout: 50,
      rollingCountTimeout: 100,
    });
    const fail = async () => {
      throw new Error("timeout");
    };

    await assert.rejects(() => cb.call(fail));
    await assert.rejects(() => cb.call(fail));
    assert.equal(cb.opened, true);

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(cb.halfOpen, true);
  });

  it("closes on success after half-open", async () => {
    const cb = new CircuitBreaker("recover", {
      errorThresholdPercentage: 50,
      volumeThreshold: 2,
      resetTimeout: 50,
      rollingCountTimeout: 100,
    });
    const fail = async () => {
      throw new Error("timeout");
    };

    await assert.rejects(() => cb.call(fail));
    await assert.rejects(() => cb.call(fail));
    assert.equal(cb.opened, true);

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(cb.halfOpen, true);

    await cb.call(async () => "ok");
    assert.equal(cb.closed, true);
  });
});
