import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseResponse, stripFences } from "../../src/review/parse-response.ts";

function validComment() {
  return {
    filePath: "src/foo.ts",
    lineNumber: 10,
    severity: "warning" as const,
    confidence: "high" as const,
    patternType: "bug",
    evidence: "null check missing",
    comment: "Consider adding null check",
  };
}

describe("stripFences", () => {
  it("removes json code fence prefix", () => {
    assert.strictEqual(stripFences("```json\nhello"), "hello");
  });

  it("removes generic code fence prefix", () => {
    assert.strictEqual(stripFences("```\nhello"), "hello");
  });

  it("removes code fence suffix", () => {
    assert.strictEqual(stripFences("hello\n```"), "hello");
  });

  it("removes both fences", () => {
    assert.strictEqual(stripFences("```json\nhello\n```"), "hello");
  });

  it("handles no fences", () => {
    assert.strictEqual(stripFences("hello world"), "hello world");
  });

  it("handles empty string", () => {
    assert.strictEqual(stripFences(""), "");
  });

  it("trims whitespace after fences", () => {
    assert.strictEqual(stripFences("```json  \n  hello  \n```  "), "hello");
  });

  it("handles case-insensitive json prefix", () => {
    assert.strictEqual(stripFences("```JSON\nhello"), "hello");
  });
});

describe("parseResponse", () => {
  it("returns empty comments for empty response", () => {
    const result = parseResponse("", "src/test.ts");
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.deepStrictEqual(result.comments, []);
    }
  });

  it("returns empty comments for whitespace-only response", () => {
    const result = parseResponse("  \n  ", "src/test.ts");
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.deepStrictEqual(result.comments, []);
    }
  });

  it("parses markdown-fenced JSON array", () => {
    const raw = `\`\`\`json\n[${JSON.stringify(validComment())}]\n\`\`\``;
    const result = parseResponse(raw, "src/foo.ts");
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.strictEqual(result.comments.length, 1);
      assert.strictEqual(result.comments[0].filePath, "src/foo.ts");
    }
  });

  it("returns error for non-JSON garbage", () => {
    const result = parseResponse("Hello world", "src/test.ts");
    assert.strictEqual(result.ok, false);
    if (!result.ok) {
      assert.ok(result.error.message.includes("Non-JSON response"));
      assert.strictEqual(result.cleaned, "Hello world");
    }
  });

  it("parses valid JSON array matching schema", () => {
    const raw = JSON.stringify([validComment()]);
    const result = parseResponse(raw, "src/foo.ts");
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.strictEqual(result.comments.length, 1);
      assert.strictEqual(result.comments[0].severity, "warning");
    }
  });

  it("returns error for JSON that is not an array", () => {
    const raw = JSON.stringify({ key: "value" });
    const result = parseResponse(raw, "src/test.ts");
    assert.strictEqual(result.ok, false);
    if (!result.ok) {
      assert.ok(result.error.message.includes("Invalid response shape"));
    }
  });

  it("returns error for partial/invalid JSON missing required fields", () => {
    const raw = JSON.stringify([{ filePath: "x" }]);
    const result = parseResponse(raw, "src/test.ts");
    assert.strictEqual(result.ok, false);
    if (!result.ok) {
      assert.ok(result.error.message.includes("Invalid response shape"));
    }
  });

  it("returns empty comments for empty array", () => {
    const raw = JSON.stringify([]);
    const result = parseResponse(raw, "src/test.ts");
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.deepStrictEqual(result.comments, []);
    }
  });

  it("returns error for null JSON", () => {
    const result = parseResponse("null", "src/test.ts");
    assert.strictEqual(result.ok, false);
  });

  it("returns error for number JSON", () => {
    const result = parseResponse("42", "src/test.ts");
    assert.strictEqual(result.ok, false);
  });

  it("parses multiple comments in one array", () => {
    const comments = [
      validComment(),
      { ...validComment(), lineNumber: 20, filePath: "src/bar.ts" },
    ];
    const raw = JSON.stringify(comments);
    const result = parseResponse(raw, "src/bar.ts");
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.strictEqual(result.comments.length, 2);
    }
  });

  it("normalizes file paths (strips a/ and b/ prefixes)", () => {
    const comment = { ...validComment(), filePath: "a/src/main.ts" };
    const raw = JSON.stringify([comment]);
    const result = parseResponse(raw, "a/src/main.ts");
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.strictEqual(result.comments[0].filePath, "src/main.ts");
    }
  });

  it("parses with generic code fence (no json marker)", () => {
    const raw = `\`\`\`\n${JSON.stringify([validComment()])}\n\`\`\``;
    const result = parseResponse(raw, "src/foo.ts");
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.strictEqual(result.comments.length, 1);
    }
  });

  it("validates enum fields — rejects invalid severity", () => {
    const bad = { ...validComment(), severity: "critical" };
    const raw = JSON.stringify([bad]);
    const result = parseResponse(raw, "src/test.ts");
    assert.strictEqual(result.ok, false);
  });

  it("validates enum fields — rejects invalid confidence", () => {
    const bad = { ...validComment(), confidence: "maybe" };
    const raw = JSON.stringify([bad]);
    const result = parseResponse(raw, "src/test.ts");
    assert.strictEqual(result.ok, false);
  });

  it("rejects non-object array elements", () => {
    const raw = JSON.stringify(["string", 42]);
    const result = parseResponse(raw, "src/test.ts");
    assert.strictEqual(result.ok, false);
  });
});
