import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DiffChunk } from "../../src/review/diff-types";
import { classifyChunks } from "../../src/review/pure-stages.ts";

function makeChunk(filePath: string, fileType: string): DiffChunk {
  return {
    filePath,
    fileType,
    raw: "",
    hunks: [],
    isNew: false,
    isDeleted: false,
  } as DiffChunk;
}

describe("classifyChunks", () => {
  it("separates reviewable from skipped files", () => {
    const chunks = [
      makeChunk("src/main.ts", "typescript"),
      makeChunk("package.json", "json"),
      makeChunk("src/lib.ts", "typescript"),
      makeChunk("README.md", "other"),
    ];

    const { reviewable, skipped } = classifyChunks(chunks);

    assert.strictEqual(reviewable.length, 2);
    assert.strictEqual(skipped.length, 2);
    assert.ok(reviewable.every((c) => !["json", "other"].includes(c.fileType)));
    assert.deepStrictEqual(skipped, ["package.json", "README.md"]);
  });

  it("handles all reviewable chunks", () => {
    const chunks = [makeChunk("a.ts", "typescript"), makeChunk("b.ts", "typescript")];

    const { reviewable, skipped } = classifyChunks(chunks);

    assert.strictEqual(reviewable.length, 2);
    assert.strictEqual(skipped.length, 0);
  });

  it("handles all skipped chunks", () => {
    const chunks = [makeChunk("package.json", "json"), makeChunk("data.xml", "other")];

    const { reviewable, skipped } = classifyChunks(chunks);

    assert.strictEqual(reviewable.length, 0);
    assert.strictEqual(skipped.length, 2);
  });

  it("handles empty array", () => {
    const { reviewable, skipped } = classifyChunks([]);

    assert.strictEqual(reviewable.length, 0);
    assert.strictEqual(skipped.length, 0);
  });

  it("returns file paths (not full chunks) for skipped", () => {
    const chunks = [makeChunk("config.json", "json")];
    const { skipped } = classifyChunks(chunks);
    assert.deepStrictEqual(skipped, ["config.json"]);
  });
});
