import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DiffChunk } from "../../src/review/diff-types";
import { buildPrompt, PROMPT_VERSION } from "../../src/review/prompts/builder.ts";

function makeChunk(raw: string, overrides?: Partial<DiffChunk>): DiffChunk {
  return {
    filePath: "src/api/users.ts",
    fileType: "ts",
    isNew: false,
    isDeleted: false,
    hunks: [],
    raw,
    ...overrides,
  };
}

describe("prompt grader", () => {
  describe("token efficiency", () => {
    it("compresses a typical backend diff to under 1600 tokens", () => {
      const raw = `+ export async function login(req: Request) {
+   const user = await db.query(\`SELECT * FROM users WHERE email = '\${req.body.email}'\`)
+   return user
+ }`;
      const { metrics } = buildPrompt(makeChunk(raw));
      assert.ok(metrics.tokenCount < 1600);
    });

    it("compresses a full-file review to under 1400 tokens", () => {
      const raw = `export function sum(a: number, b: number) {
  return a + b
}`;
      const { metrics } = buildPrompt(makeChunk(raw, { filePath: "src/math.ts", fileType: "ts" }));
      assert.ok(metrics.tokenCount < 1400);
    });

    it("tracks version", () => {
      const { metrics } = buildPrompt(makeChunk("+ const x = 1"));
      assert.strictEqual(metrics.version, PROMPT_VERSION);
    });
  });

  describe("hallucination resistance", () => {
    it("requires evidence before flagging", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1"));
      assert.ok(prompt.includes("evidence-backed findings"));
      assert.ok(prompt.includes("Report only evidence-backed"));
    });

    it("obligates proof for every finding", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1"));
      assert.ok(prompt.includes("evidence-backed findings"));
    });

    it("forbids fabricating issues", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1"));
      assert.ok(prompt.includes("Avoid speculative wording"));
    });
  });

  describe("structural quality", () => {
    it("contains zero XML tags", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1"));
      assert.ok(!/<[a-z_]+>/.test(prompt));
    });

    it("places FINAL RULES after EXAMPLES and before raw diff", () => {
      const raw = "+ const x = 1";
      const { prompt } = buildPrompt(makeChunk(raw));
      const finalRulesIndex = prompt.indexOf("FINAL RULES:");
      const examplesIndex = prompt.indexOf("EXAMPLES:");
      const rawDiffIndex = prompt.indexOf(raw);

      assert.ok(finalRulesIndex > examplesIndex);
      assert.ok(finalRulesIndex < rawDiffIndex);
    });

    it("uses compact severity notation", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1"));
      assert.ok(prompt.includes("SEVERITY:"));
      assert.ok(prompt.includes("error"));
      assert.ok(prompt.includes("warning"));
      assert.ok(prompt.includes("suggestion"));
      assert.ok(!prompt.includes("exploitable vulnerability"));
    });

    it("uses compact schema without verbose descriptions", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1"));
      assert.ok(prompt.includes("SCHEMA:"));
      assert.ok(!prompt.includes('"description"'));
    });

    it("outputs only JSON array instructions", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1"));
      assert.ok(prompt.includes("JSON array only"));
      assert.ok(prompt.includes("No markdown"));
    });
  });

  describe("dynamic rule injection", () => {
    it("injects ASYNC rules when code uses async/await", () => {
      const raw = "+ async function fetch() { await db.get() }";
      const { metrics } = buildPrompt(makeChunk(raw));
      assert.ok(metrics.injectedRules.includes("async"));
    });

    it("injects FS rules when code touches filesystem", () => {
      const raw = "+ fs.readFileSync('data.txt')";
      const { metrics } = buildPrompt(makeChunk(raw));
      assert.ok(metrics.injectedRules.includes("fs"));
    });

    it("injects FRONTEND rules for Vue files", () => {
      const raw = '+ <div v-html="userContent" />';
      const { metrics } = buildPrompt(makeChunk(raw, { filePath: "src/App.vue", fileType: "vue" }));
      assert.ok(metrics.injectedRules.includes("frontend"));
    });

    it("injects SQL rules when raw SQL is detected", () => {
      const raw = "+ db.query('SELECT * FROM users')";
      const { metrics } = buildPrompt(makeChunk(raw));
      assert.ok(metrics.injectedRules.includes("sql"));
    });

    it("injects PARSE rules when JSON.parse or eval appear", () => {
      const raw = "+ const data = JSON.parse(input)";
      const { metrics } = buildPrompt(makeChunk(raw));
      assert.ok(metrics.injectedRules.includes("parse"));
    });

    it("does not inject irrelevant rules", () => {
      const raw = "+ const x = 1 + 2";
      const { metrics } = buildPrompt(makeChunk(raw));
      assert.ok(!metrics.injectedRules.includes("fs"));
      assert.ok(!metrics.injectedRules.includes("sql"));
      assert.ok(!metrics.injectedRules.includes("frontend"));
    });

    it("includes backend baseline for TS/JS/PHP", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1", { fileType: "ts" }));
      assert.ok(prompt.includes("BACKEND:"));
    });

    it("omits backend baseline for non-backend files", () => {
      const { prompt } = buildPrompt(makeChunk("+ const x = 1", { fileType: "json" }));
      assert.ok(!prompt.includes("BACKEND:"));
    });
  });

  describe("diff format handling", () => {
    it("marks unified diffs correctly", () => {
      const raw = "+ const added = true\n- const removed = false";
      const { prompt } = buildPrompt(makeChunk(raw));
      assert.ok(prompt.includes("+ = added (review target)"));
      assert.ok(prompt.includes("- = removed (ignore)"));
    });

    it("marks full-file reviews correctly", () => {
      const raw = "export function sum(a, b) { return a + b }";
      const { prompt } = buildPrompt(makeChunk(raw));
      assert.ok(prompt.includes("FULL FILE: review every line"));
    });
  });
});
