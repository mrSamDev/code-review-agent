import type { AgentBounds } from "@/review/agent/types";

export const DEFAULT_BOUNDS: AgentBounds = {
  maxIterations: 4,
  maxToolCallsTotal: 8,
  maxGetFullFileCalls: 5,
  maxQueryMemoryCalls: 2,
  maxSearchCodebaseCalls: 3,
  maxToolResultTokens: 8000,
  maxFileBytes: 500 * 1024,
  maxTotalTokens: 16000,
  maxLatencyMs: 30000,
};

export class AgentBoundsTracker {
  private bounds: AgentBounds;
  private iterationCount = 0;
  private totalToolCalls = 0;
  private getFullFileCalls = 0;
  private queryMemoryCalls = 0;
  private searchCodebaseCalls = 0;
  private tokensUsed = 0;
  private totalLatencyMs = 0;

  constructor(bounds?: AgentBounds) {
    this.bounds = bounds ?? DEFAULT_BOUNDS;
  }

  canIterate(): boolean {
    if (this.iterationCount >= this.bounds.maxIterations) return false;
    if (this.bounds.maxTotalTokens !== undefined && this.tokensUsed >= this.bounds.maxTotalTokens) {
      return false;
    }
    if (this.bounds.maxLatencyMs !== undefined && this.totalLatencyMs >= this.bounds.maxLatencyMs) {
      return false;
    }
    return true;
  }

  canCallTool(name: string): boolean {
    if (this.totalToolCalls >= this.bounds.maxToolCallsTotal) return false;
    if (name === "get_full_file" && this.getFullFileCalls >= this.bounds.maxGetFullFileCalls)
      return false;
    if (name === "query_memory" && this.queryMemoryCalls >= this.bounds.maxQueryMemoryCalls)
      return false;
    if (name === "search_codebase" && this.searchCodebaseCalls >= this.bounds.maxSearchCodebaseCalls)
      return false;
    return true;
  }

  recordIteration(): void {
    this.iterationCount++;
  }

  recordToolCall(name: string): void {
    this.totalToolCalls++;
    if (name === "get_full_file") this.getFullFileCalls++;
    if (name === "query_memory") this.queryMemoryCalls++;
    if (name === "search_codebase") this.searchCodebaseCalls++;
  }

  recordTokens(count: number): void {
    this.tokensUsed += count;
  }

  recordLatency(ms: number): void {
    this.totalLatencyMs += ms;
  }

  getRemainingTokens(): number {
    if (this.bounds.maxTotalTokens === undefined) return Infinity;
    return Math.max(0, this.bounds.maxTotalTokens - this.tokensUsed);
  }
}
