
function assertPositive(label: string, n: number): void {
  if (!Number.isFinite(n) || n < 0) {
    throw new TypeError(`${label} must be a finite non-negative number, got ${n}`);
  }
}

export interface ReviewBudget {
  maxTokens: number;
  maxCalls: number;
  maxWallClockMs: number;
}

export const DEFAULT_REVIEW_BUDGET: ReviewBudget = {
  maxTokens: 80_000,
  maxCalls: 40,
  maxWallClockMs: 120_000,
};

export class BudgetTracker {
  private budget: ReviewBudget;
  private tokens = 0;
  private calls = 0;
  private startMs: number;

  constructor(budget: ReviewBudget) {
    assertPositive("maxTokens", budget.maxTokens);
    assertPositive("maxCalls", budget.maxCalls);
    assertPositive("maxWallClockMs", budget.maxWallClockMs);
    this.budget = budget;
    this.startMs = Date.now();
  }

  canSpendTokens(n: number): boolean {
    assertPositive("n", n);
    return this.tokens + n <= this.budget.maxTokens;
  }

  canMakeCall(): boolean {
    return this.calls + 1 <= this.budget.maxCalls;
  }

  withinTime(): boolean {
    return Date.now() - this.startMs <= this.budget.maxWallClockMs;
  }

  isWithinBudget(extraTokens = 0): boolean {
    assertPositive("extraTokens", extraTokens);
    return (
      this.tokens + extraTokens <= this.budget.maxTokens &&
      this.calls < this.budget.maxCalls &&
      this.withinTime()
    );
  }

  spend(tokens: number): void {
    assertPositive("tokens", tokens);
    this.tokens += tokens;
    this.calls++;
  }

  get remaining(): { tokens: number; calls: number; wallClockMs: number } {
    return {
      tokens: Math.max(0, this.budget.maxTokens - this.tokens),
      calls: Math.max(0, this.budget.maxCalls - this.calls),
      wallClockMs: Math.max(0, this.budget.maxWallClockMs - (Date.now() - this.startMs)),
    };
  }
}
