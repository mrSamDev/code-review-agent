import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatCommentBody } from "../../src/review/comment-formatter.ts";

describe("comment-formatter", () => {
  describe("formatCommentBody", () => {
    it("formats error severity with 🚨 icon", () => {
      const body = formatCommentBody({
        severity: "error",
        confidence: "high",
        patternType: "sql_injection",
        evidence: "raw input in SQL query",
        comment: "Use parameterized queries",
      });

      assert.ok(body.startsWith("🚨"));
      assert.ok(body.includes("✅")); // high confidence badge
      assert.ok(body.includes("sql injection")); // underscores replaced
      assert.ok(body.includes("**Evidence:**"));
      assert.ok(body.includes("raw input in SQL query"));
      assert.ok(body.includes("Use parameterized queries"));
    });

    it("formats warning severity with ⚠️ icon", () => {
      const body = formatCommentBody({
        severity: "warning",
        confidence: "medium",
        patternType: "race_condition",
        evidence: "shared state without lock",
        comment: "Add mutex",
      });

      assert.ok(body.startsWith("⚠️"));
      assert.ok(body.includes("⚠️")); // medium confidence badge
    });

    it("formats suggestion severity with 💡 icon", () => {
      const body = formatCommentBody({
        severity: "suggestion",
        confidence: "low",
        patternType: "inefficient_loop",
        evidence: "O(n²) inside hot path",
        comment: "Consider hash lookup",
      });

      assert.ok(body.startsWith("💡"));
      assert.ok(body.includes("❓")); // low confidence badge
    });

    it("replaces underscores with spaces in patternType", () => {
      const body = formatCommentBody({
        severity: "error",
        confidence: "high",
        patternType: "unhandled_promise_rejection",
        evidence: "no catch",
        comment: "Add error handling",
      });

      assert.ok(!body.includes("unhandled_promise_rejection"));
      assert.ok(body.includes("unhandled promise rejection"));
    });

    it("preserves patternType without underscores", () => {
      const body = formatCommentBody({
        severity: "warning",
        confidence: "high",
        patternType: "bug",
        evidence: "null check missing",
        comment: "Add null guard",
      });

      assert.ok(body.includes("bug"));
    });
  });
});
