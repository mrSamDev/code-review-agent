import { tokenBudgetRejectedTotal, tokenBudgetUtilization } from "@/observability/metrics";
import { attempt } from "@/utils/result";
import { getSharedEncoder } from "@/utils/tiktoken";

const ENCODER = getSharedEncoder();

export interface BudgetItem {
  tag: string;
  content: string;
  rank: number;
  tokens: number;
}

export interface RejectedItem {
  tag: string;
  rank: number;
  tokens: number;
  reason: "budget_exceeded" | "budget_truncated";
}

const MIN_TRUNCATION_REMAINING = 80;
const TRUNCATION_MARKER_TOKENS = 15;

/**
 * Token budget for LLM context assembly.
 * Truncates highest-ranked overflow item, rejects the rest.
 */
export class TokenBudget {
  private items: BudgetItem[] = [];
  private readonly cap: number;
  private lastIncluded: BudgetItem[] = [];
  private lastRejected: RejectedItem[] = [];

  constructor(cap: number = 4000) {
    if (cap < 0) {
      throw new Error(`TokenBudget cap must be non-negative, got ${cap}`);
    }
    this.cap = cap;
  }

  add(tag: string, content: string, rank: number): void {
    const tokens = this.countTokens(content);
    this.items.push({ tag, content, rank, tokens });
  }

  render(): string {
    // Sort by rank (desc), then tag (asc) for deterministic ordering
    const sorted = [...this.items].sort((a, b) => {
      const rankDiff = b.rank - a.rank;
      if (rankDiff !== 0) return rankDiff;
      return a.tag.localeCompare(b.tag);
    });

    const included: BudgetItem[] = [];
    const rejected: RejectedItem[] = [];
    let runningTotal = 0;
    let truncatedHighestOverflow = false;

    for (const item of sorted) {
      if (runningTotal + item.tokens <= this.cap) {
        included.push(item);
        runningTotal += item.tokens;
      } else if (
        // Truncate the highest-ranked overflow item once, if enough room remains
        !truncatedHighestOverflow &&
        runningTotal < this.cap - MIN_TRUNCATION_REMAINING &&
        item.tokens > MIN_TRUNCATION_REMAINING
      ) {
        const remaining = this.cap - runningTotal;
        const truncatedContent = this.truncateToTokens(
          item.content,
          remaining - TRUNCATION_MARKER_TOKENS
        );
        if (truncatedContent.length > 0) {
          included.push({ ...item, content: truncatedContent, tokens: remaining });
          runningTotal += remaining;
          rejected.push({
            tag: item.tag,
            rank: item.rank,
            tokens: item.tokens,
            reason: "budget_truncated",
          });
        } else {
          rejected.push({
            tag: item.tag,
            rank: item.rank,
            tokens: item.tokens,
            reason: "budget_exceeded",
          });
        }
        truncatedHighestOverflow = true;
      } else {
        rejected.push({
          tag: item.tag,
          rank: item.rank,
          tokens: item.tokens,
          reason: "budget_exceeded",
        });
      }
    }

    this.lastIncluded = included;
    this.lastRejected = rejected;

    // Emit metrics
    const utilization = this.cap > 0 ? runningTotal / this.cap : 0;
    tokenBudgetUtilization.observe(utilization);
    for (const _r of rejected) {
      tokenBudgetRejectedTotal.inc();
    }

    return included.map((item) => item.content).join("\n\n");
  }

  getIncludedTokenCount(): number {
    return this.lastIncluded.reduce((sum, item) => sum + item.tokens, 0);
  }

  getIncludedTags(): string[] {
    return this.lastIncluded.map((item) => item.tag);
  }

  getRejectedItems(): RejectedItem[] {
    return this.lastRejected;
  }

  getRejectedCount(): number {
    return this.lastRejected.length;
  }

  destroy(): void {
    // No-op: encoder is a process-level singleton
    // Freed only on process shutdown via utils/tiktoken.ts
  }

  private countTokens(text: string): number {
    const [error, tokens] = attempt(() => ENCODER.encode(text));
    if (error) {
      return Math.ceil(text.length / 4);
    }
    return tokens.length;
  }

  /**
   * Character-based approximation: 4 chars ≈ 1 token.
   * Appends [...truncated] marker.
   */
  private truncateToTokens(text: string, maxTokens: number): string {
    if (maxTokens <= 0) return "";
    const charCount = text.length;
    const tokenCount = this.countTokens(text);
    if (tokenCount <= maxTokens) return text;
    const ratio = tokenCount / Math.max(1, charCount);
    const maxChars = Math.floor(maxTokens / Math.max(ratio, 0.15));
    const marker = "\n[...truncated]";
    const truncated = text.slice(0, Math.max(0, maxChars - marker.length));
    return truncated + marker;
  }
}
