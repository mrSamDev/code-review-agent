import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChunkReviewResult } from "../../src/review/reviewer.ts";
import { StageError } from "../../src/review/stage.ts";

describe("reviewChunk discriminated union return", () => {
  describe("ChunkReviewResult type narrowing", () => {
    it("narrows to success branch when ok is true", () => {
      const result: ChunkReviewResult = {
        ok: true,
        data: {
          comments: [
            {
              filePath: "src/foo.ts",
              lineNumber: 10,
              severity: "warning",
              confidence: "high",
              patternType: "bug",
              evidence: "test",
              comment: "Test comment",
            },
          ],
        },
      };

      if (result.ok) {
        assert.strictEqual(result.data.comments.length, 1);
        assert.strictEqual(result.data.comments[0].filePath, "src/foo.ts");
      } else {
        assert.fail("Should be success branch");
      }
    });

    it("narrows to error branch when ok is false", () => {
      const result: ChunkReviewResult = {
        ok: false,
        error: new StageError("chunk", "LLM returned invalid JSON"),
      };

      if (!result.ok) {
        assert.strictEqual(result.error.message, "LLM returned invalid JSON");
        assert.strictEqual(result.error.stage, "chunk");
      } else {
        assert.fail("Should be error branch");
      }
    });

    it("allows exhaustive switch over discriminator", () => {
      function handleResult(result: ChunkReviewResult): string {
        if (result.ok) {
          return `${result.data.comments.length} comments`;
        }
        return `error: ${result.error.message}`;
      }

      const success: ChunkReviewResult = { ok: true, data: { comments: [] } };
      const failure: ChunkReviewResult = { ok: false, error: new StageError("chunk", "timeout") };

      assert.strictEqual(handleResult(success), "0 comments");
      assert.strictEqual(handleResult(failure), "error: timeout");
    });
  });
});
