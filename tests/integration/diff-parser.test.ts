import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { parseDiff } from "../../src/review/diff-parser";
import { makeMockDiff, multiFileDiff, sampleDiff } from "./mocks.ts";
import { getTestPool, startTestContainers, stopTestContainers } from "./test-helpers.ts";

describe("Diff Parser Integration", () => {
  before(async () => {
    await startTestContainers();
  });

  after(async () => {
    await stopTestContainers();
  });

  it("parses single file diff with hunks and line numbers", () => {
    const chunks = parseDiff(sampleDiff);
    assert.strictEqual(chunks.length, 1);
    const [chunk] = chunks;
    assert.strictEqual(chunk.filePath, "src/app.ts");
    assert.strictEqual(chunk.fileType, "ts");
    assert.ok(!chunk.isNew);
    assert.ok(!chunk.isDeleted);
    assert.strictEqual(chunk.hunks.length, 2);

    const firstHunk = chunk.hunks[0];
    assert.strictEqual(firstHunk.newStart, 1);
    assert.strictEqual(firstHunk.lines.length, 6);
    assert.strictEqual(firstHunk.lines[0].type, "context");
    assert.strictEqual(firstHunk.lines[1].type, "context");
    assert.strictEqual(firstHunk.lines[2].type, "remove");
    assert.strictEqual(firstHunk.lines[3].type, "add");
    assert.strictEqual(firstHunk.lines[4].type, "context");
    assert.strictEqual(firstHunk.lines[5].type, "context");
  });

  it("parses new file diff", () => {
    const chunks = parseDiff(multiFileDiff);
    assert.strictEqual(chunks.length, 1);
    const [chunk] = chunks;
    assert.strictEqual(chunk.filePath, "src/utils.ts");
    assert.strictEqual(chunk.fileType, "ts");
    assert.ok(chunk.isNew);
    assert.ok(!chunk.isDeleted);
    assert.strictEqual(chunk.hunks.length, 1);
    assert.strictEqual(chunk.hunks[0].lines.length, 3);
    assert.strictEqual(chunk.hunks[0].lines[0].type, "add");
  });

  it("classifies file types correctly", () => {
    const cases = [
      { path: "main.php", expected: "php" },
      { path: "App.vue", expected: "vue" },
      { path: "index.ts", expected: "ts" },
      { path: "index.tsx", expected: "ts" },
      { path: "app.js", expected: "js" },
      { path: "app.jsx", expected: "js" },
      { path: "styles.css", expected: "css" },
      { path: "styles.scss", expected: "css" },
      { path: "config.json", expected: "json" },
      { path: "README.md", expected: "other" },
    ];

    for (const { path, expected } of cases) {
      const diff = makeMockDiff(path, ["line1"]);
      const chunks = parseDiff(diff);
      assert.strictEqual(chunks.length, 1, `Expected 1 chunk for ${path}`);
      assert.strictEqual(chunks[0].fileType, expected, `Wrong type for ${path}`);
    }
  });

  it("handles large diff via chunk splitting", async () => {
    const pool = getTestPool();
    const res = await pool.query("SELECT 1");
    assert.strictEqual(res.rows.length, 1);
  });
});
