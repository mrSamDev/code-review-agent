import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterReviewableChunks } from "../../src/review/diff-fetch.ts";
import { parseDiff } from "../../src/review/diff-parser";

describe("diff-fetch", () => {
  describe("filterReviewableChunks", () => {
    it("splits chunks into reviewable and skipped", () => {
      const rawDiff = [
        "diff --git a/src/app.ts b/src/app.ts",
        "--- a/src/app.ts",
        "+++ b/src/app.ts",
        "@@ -1,3 +1,4 @@",
        "+const x = 1;",
        " const y = 2;",
        "",
        "diff --git a/package.json b/package.json",
        "--- a/package.json",
        "+++ b/package.json",
        "@@ -1,2 +1,2 @@",
        '+  "version": "2.0.0",',
        '-  "version": "1.0.0",',
      ].join("\n");

      const chunks = parseDiff(rawDiff);
      const { reviewable, skipped } = filterReviewableChunks(chunks);

      assert.strictEqual(reviewable.length, 1);
      assert.strictEqual(reviewable[0].filePath, "src/app.ts");
      assert.ok(skipped.includes("package.json"));
    });

    it("returns all chunks as reviewable when none are json/other", () => {
      const rawDiff = [
        "diff --git a/src/foo.ts b/src/foo.ts",
        "--- a/src/foo.ts",
        "+++ b/src/foo.ts",
        "@@ -1,2 +1,3 @@",
        "+const x = 1;",
        " const y = 2;",
      ].join("\n");

      const chunks = parseDiff(rawDiff);
      const { reviewable, skipped } = filterReviewableChunks(chunks);

      assert.strictEqual(reviewable.length, 1);
      assert.strictEqual(skipped.length, 0);
    });

    it("returns all chunks as skipped when all are json", () => {
      const rawDiff = [
        "diff --git a/a.json b/a.json",
        "--- a/a.json",
        "+++ a/a.json",
        "@@ -1,2 +1,2 @@",
        '+  "a": 1,',
        '-  "a": 0,',
      ].join("\n");

      const chunks = parseDiff(rawDiff);
      const { reviewable, skipped } = filterReviewableChunks(chunks);

      assert.strictEqual(reviewable.length, 0);
      assert.strictEqual(skipped.length, 1);
    });
  });
});
