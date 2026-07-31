import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aggregateResults } from "../../src/review/comment-post.ts";
import type { ReviewComment } from "../../src/review/parse-response.ts";
import { filterLowConfidence } from "../../src/review/pure-stages.ts";
import type { ChunkReviewResult } from "../../src/review/reviewer.ts";
import { StageError } from "../../src/review/stage.ts";

function makeComment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    filePath: "src/foo.ts",
    lineNumber: 10,
    severity: "warning",
    confidence: "high",
    patternType: "bug",
    evidence: "null check missing",
    comment: "Consider adding null check",
    ...overrides,
  };
}

describe("comment-post", () => {
  describe("aggregateResults", () => {
    it("collects comments from successful chunk results", () => {
      const results: ChunkReviewResult[] = [
        { ok: true, data: { comments: [makeComment(), makeComment({ lineNumber: 20 })] } },
        { ok: true, data: { comments: [makeComment({ filePath: "src/bar.ts" })] } },
      ];

      const { comments, chunkErrors } = aggregateResults(results);

      assert.strictEqual(comments.length, 3);
      assert.strictEqual(chunkErrors, 0);
    });

    it("counts errors for failed chunks", () => {
      const results: ChunkReviewResult[] = [
        { ok: true, data: { comments: [makeComment()] } },
        { ok: false, error: new StageError("chunk", "LLM timeout") },
        { ok: false, error: new StageError("chunk", "Invalid JSON") },
      ];

      const { comments, chunkErrors } = aggregateResults(results);

      assert.strictEqual(comments.length, 1);
      assert.strictEqual(chunkErrors, 2);
    });

    it("handles mixed results", () => {
      const results: ChunkReviewResult[] = [
        { ok: true, data: { comments: [makeComment(), makeComment({ severity: "error" })] } },
        { ok: true, data: { comments: [] } },
        { ok: false, error: new StageError("chunk", "timeout") },
      ];

      const { comments, chunkErrors } = aggregateResults(results);

      assert.strictEqual(comments.length, 2);
      assert.strictEqual(chunkErrors, 1);
    });

    it("returns empty for no results", () => {
      const { comments, chunkErrors } = aggregateResults([]);

      assert.strictEqual(comments.length, 0);
      assert.strictEqual(chunkErrors, 0);
    });
  });

  describe("filterLowConfidence", () => {
    it("removes low-confidence findings when enabled", () => {
      const comments = [
        makeComment({ confidence: "high" }),
        makeComment({ confidence: "low" }),
        makeComment({ confidence: "medium" }),
        makeComment({ confidence: "low" }),
      ];

      const { filtered } = filterLowConfidence(comments, true);

      assert.strictEqual(filtered.length, 2);
      assert.ok(filtered.every((c) => c.confidence !== "low"));
    });

    it("keeps all findings when filtering is disabled", () => {
      const comments = [
        makeComment({ confidence: "high" }),
        makeComment({ confidence: "low" }),
        makeComment({ confidence: "medium" }),
      ];

      const { filtered } = filterLowConfidence(comments, false);

      assert.strictEqual(filtered.length, 3);
    });

    it("handles empty array", () => {
      const { filtered } = filterLowConfidence([], true);
      assert.strictEqual(filtered.length, 0);
    });

    it("preserves order of non-filtered findings", () => {
      const comments = [
        makeComment({ confidence: "high", filePath: "a.ts" }),
        makeComment({ confidence: "low", filePath: "b.ts" }),
        makeComment({ confidence: "medium", filePath: "c.ts" }),
      ];

      const { filtered } = filterLowConfidence(comments, true);

      assert.strictEqual(filtered[0].filePath, "a.ts");
      assert.strictEqual(filtered[1].filePath, "c.ts");
    });
  });
});
