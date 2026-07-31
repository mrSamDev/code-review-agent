import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BudgetTracker, DEFAULT_REVIEW_BUDGET } from "../../src/review/budget.ts";

describe("BudgetTracker", () => {
  it("tracks token spend and rejects when cap exceeded", () => {
    const tracker = new BudgetTracker(DEFAULT_REVIEW_BUDGET);
    assert.equal(tracker.isWithinBudget(), true);

    tracker.spend(DEFAULT_REVIEW_BUDGET.maxTokens - 1);
    assert.equal(tracker.isWithinBudget(), true);

    tracker.spend(2);
    assert.equal(tracker.isWithinBudget(), false);
  });

  it("tracks call count", () => {
    const tracker = new BudgetTracker({ ...DEFAULT_REVIEW_BUDGET, maxCalls: 2 });
    assert.equal(tracker.canMakeCall(), true);

    tracker.spend(0);
    assert.equal(tracker.canMakeCall(), true);

    tracker.spend(0);
    assert.equal(tracker.canMakeCall(), false);
  });

  it("tracks wall-clock time", async () => {
    const tracker = new BudgetTracker({ ...DEFAULT_REVIEW_BUDGET, maxWallClockMs: 10 });
    assert.equal(tracker.withinTime(), true);

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(tracker.withinTime(), false);
    assert.equal(tracker.isWithinBudget(), false);
  });

  it("reports remaining budget", () => {
    const tracker = new BudgetTracker(DEFAULT_REVIEW_BUDGET);
    tracker.spend(1000);

    const remaining = tracker.remaining;
    assert.equal(remaining.tokens, DEFAULT_REVIEW_BUDGET.maxTokens - 1000);
    assert.equal(remaining.calls, DEFAULT_REVIEW_BUDGET.maxCalls - 1);
    assert.ok(remaining.wallClockMs > 0);
  });
});
