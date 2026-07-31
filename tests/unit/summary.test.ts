import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ReviewComment } from "../../src/review/parse-response.ts";
import { buildSummaryComment, emptySummaryComment } from "../../src/review/summary.ts";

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

describe("summary", () => {
  describe("emptySummaryComment", () => {
    it("returns message when no code changes", () => {
      const msg = emptySummaryComment();
      assert.ok(msg.includes("No code changes detected"));
      assert.ok(msg.includes("✅"));
    });
  });

  describe("buildSummaryComment", () => {
    it("shows 🚨 header when errors present", () => {
      const comments = [makeComment({ severity: "error" }), makeComment({ severity: "warning" })];
      const summary = buildSummaryComment(comments, 3, 5);
      assert.ok(summary.includes("🚨 AI Review Complete — Issues Found"));
      assert.ok(summary.includes("**Files reviewed:** 5"));
      assert.ok(summary.includes("**Total findings:** 2"));
      assert.ok(summary.includes("(1 low-confidence filtered)"));
    });

    it("shows ✅ header when no errors", () => {
      const comments = [
        makeComment({ severity: "warning" }),
        makeComment({ severity: "suggestion" }),
      ];
      const summary = buildSummaryComment(comments, 2, 3);
      assert.ok(summary.includes("✅ AI Review Complete"));
      assert.ok(!summary.includes("Issues Found"));
    });

    it("shows 🎉 message when no comments", () => {
      const summary = buildSummaryComment([], 0, 2);
      assert.ok(summary.includes("No issues found"));
      assert.ok(summary.includes("Great work! 🎉"));
      assert.ok(summary.includes("**Files reviewed:** 2"));
    });

    it("lists error/warning/suggestion counts", () => {
      const comments = [
        makeComment({ severity: "error" }),
        makeComment({ severity: "error" }),
        makeComment({ severity: "warning" }),
        makeComment({ severity: "suggestion" }),
      ];
      const summary = buildSummaryComment(comments, 4, 5);
      assert.ok(summary.includes("🚨 **2 error(s)**"));
      assert.ok(summary.includes("⚠️ **1 warning(s)**"));
      assert.ok(summary.includes("💡 **1 suggestion(s)**"));
    });

    it("groups comments by file path", () => {
      const comments = [
        makeComment({ filePath: "src/a.ts", lineNumber: 5, severity: "error" }),
        makeComment({ filePath: "src/a.ts", lineNumber: 12, severity: "warning" }),
        makeComment({ filePath: "src/b.ts", lineNumber: 3, severity: "suggestion" }),
      ];
      const summary = buildSummaryComment(comments, 3, 2);

      assert.ok(summary.includes("### 📄 src/a.ts"));
      assert.ok(summary.includes("### 📄 src/b.ts"));
      assert.ok(summary.includes("🚨 **Line 5**"));
      assert.ok(summary.includes("⚠️ **Line 12**"));
      assert.ok(summary.includes("💡 **Line 3**"));
    });

    it("shows total findings count without filtered note when none filtered", () => {
      const comments = [makeComment()];
      const summary = buildSummaryComment(comments, 1, 1);
      assert.ok(summary.includes("**Total findings:** 1"));
      assert.ok(!summary.includes("(0 low-confidence filtered)"));
    });

    it("shows filtered count when totalFound > comments.length", () => {
      const comments = [makeComment()];
      const summary = buildSummaryComment(comments, 5, 3);
      assert.ok(summary.includes("**Total findings:** 1"));
      assert.ok(summary.includes("(4 low-confidence filtered)"));
    });

    it("shows severity-specific icons per comment in details section", () => {
      const comments = [
        makeComment({ severity: "error", filePath: "x.ts", lineNumber: 1 }),
        makeComment({ severity: "suggestion", filePath: "x.ts", lineNumber: 2 }),
      ];
      const summary = buildSummaryComment(comments, 2, 1);
      assert.ok(summary.includes("🚨 **Line 1**"));
      assert.ok(summary.includes("💡 **Line 2**"));
    });
  });
});
