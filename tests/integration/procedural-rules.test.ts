import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import {
  createRule,
  deactivateRule,
  getActiveRules,
  RULE_TOKEN_CAP,
  type RuleType,
  renderRules,
} from "../../src/memory/procedural/rules.ts";
import { repoRules } from "../../src/memory/schema.ts";
import { getTestDb, startTestContainers, stopTestContainers } from "./test-helpers.ts";

describe("Procedural rules", () => {
  before(async () => {
    await startTestContainers();
  });

  after(async () => {
    await stopTestContainers();
  });

  describe("S2-T01: repo_rules CRUD", () => {
    it("createRule validates rule_type enum", async () => {
      const db = getTestDb();
      const rule = await createRule(db, {
        repo: "test/repo",
        ruleType: "ignore",
        payload: { glob: "**/*.test.ts" },
      });
      assert.strictEqual(rule.ruleType, "ignore");
      assert.strictEqual(rule.repo, "test/repo");
      assert.strictEqual(rule.active, true);
    });

    it("createRule rejects invalid payload via Zod", async () => {
      const db = getTestDb();
      await assert.rejects(
        createRule(db, {
          repo: "test/repo",
          ruleType: "ignore",
          // biome-ignore lint/suspicious/noExplicitAny: test fixture
          payload: { missingGlob: "**/*.test.ts" } as any,
        }),
        { message: /glob/ }
      );
    });

    it("createRule rejects unknown rule type", async () => {
      const db = getTestDb();
      await assert.rejects(
        createRule(db, {
          repo: "test/repo",
          ruleType: "unknown" as RuleType,
          payload: { foo: "bar" },
        }),
        { message: /Unknown rule_type/ }
      );
    });

    it("duplicate rules rejected by unique constraint", async () => {
      const db = getTestDb();
      const payload = { glob: "src/auth/**", reason: "auth" };

      await createRule(db, {
        repo: "test/repo-dup",
        ruleType: "ignore",
        payload,
      });

      await assert.rejects(
        createRule(db, {
          repo: "test/repo-dup",
          ruleType: "ignore",
          payload,
        })
      );
    });

    it("getActiveRules returns only active rules for repo", async () => {
      const db = getTestDb();
      await createRule(db, {
        repo: "test/active-repo",
        ruleType: "ignore",
        payload: { glob: "*.md" },
      });

      await db.insert(repoRules).values({
        repo: "test/active-repo",
        ruleType: "ignore",
        payload: { glob: "*.log" },
        payloadHash: "dup-hash-123",
        active: false,
      });

      const active = await getActiveRules(db, "test/active-repo");
      assert.strictEqual(active.length, 1);
      assert.strictEqual(active[0].active, true);
    });

    it("deactivateRule sets active=false and returns true", async () => {
      const db = getTestDb();
      const rule = await createRule(db, {
        repo: "test/deact-repo",
        ruleType: "ignore",
        payload: { glob: "tmp/**" },
      });

      const ok = await deactivateRule(db, rule.id, "test-user");
      assert.strictEqual(ok, true);

      const updated = await db.select().from(repoRules).where(eq(repoRules.id, rule.id));
      assert.strictEqual(updated[0].active, false);
      assert.strictEqual(updated[0].deactivatedBy, "test-user");
      assert.ok(updated[0].deactivatedAt instanceof Date);
    });

    it("deactivateRule returns false for non-existent rule", async () => {
      const db = getTestDb();
      const ok = await deactivateRule(db, "00000000-0000-0000-0000-000000000000", "test-user");
      assert.strictEqual(ok, false);
    });
  });

  describe("S2-T03: renderRules with 500-token cap", () => {
    it("empty rules returns empty result", () => {
      const result = renderRules([]);
      assert.strictEqual(result.text, "");
      assert.strictEqual(result.includedCount, 0);
      assert.strictEqual(result.droppedCount, 0);
      assert.strictEqual(result.includedTokens, 0);
    });

    it("renders single rule from DB", async () => {
      const db = getTestDb();
      const rule = await createRule(db, {
        repo: "test/render-single",
        ruleType: "ignore",
        payload: { glob: "*.test.ts", reason: "noisy" },
        glob: "*.test.ts",
      });

      const result = renderRules([rule]);
      assert.ok(result.text.includes("Repository Rules:"));
      assert.ok(result.text.includes("Skip files matching"));
      assert.strictEqual(result.includedCount, 1);
      assert.ok(result.includedTokens > 0);
    });

    it("logs dropped rules when cap exceeded", async () => {
      const db = getTestDb();
      const rules = [];

      for (let i = 0; i < 50; i++) {
        const rule = await createRule(db, {
          repo: `test/cap-repo`,
          ruleType: "ignore",
          payload: { glob: `*.test-${i}.ts`, reason: "a".repeat(100) },
          glob: `*.test-${i}.ts`,
        });
        rules.push(rule);
      }

      const result = renderRules(rules);
      assert.ok(result.droppedCount > 0);
      assert.ok(result.includedTokens <= RULE_TOKEN_CAP);
      assert.strictEqual(result.droppedCount, 32);
    });

    it("rules sorted by type then glob for stable output", async () => {
      const db = getTestDb();
      const repo = "test/sort-repo";

      await createRule(db, {
        repo,
        ruleType: "scope",
        payload: { pathPrefix: "src/billing", reviewDepth: "full" },
      });

      await createRule(db, {
        repo,
        ruleType: "ignore",
        payload: { glob: "*.test.ts" },
        glob: "*.test.ts",
      });

      const active = await getActiveRules(db, repo);
      const result = renderRules(active);
      const result2 = renderRules(active);
      assert.strictEqual(result.text, result2.text);
    });
  });

  describe("S2-T04: Prompt builder rules injection", () => {
    it("buildPrompt includes rules text when provided", async () => {
      const { buildPrompt } = await import("../../src/review/prompts/builder.ts");
      const chunk = {
        filePath: "src/index.ts",
        fileType: "typescript",
        raw: "+ const x = 1;\n",
        additions: ["const x = 1;"],
        deletions: [],
        isNewFile: false,
        isDeleted: false,
      };

      const rulesText = 'Repository Rules:\n- [ignore] Skip files matching "*.test.ts"';
      // biome-ignore lint/suspicious/noExplicitAny: test fixture
      const { prompt } = buildPrompt(chunk as any, rulesText);

      assert.ok(prompt.includes("REPO RULES:"));
      assert.ok(prompt.includes("Skip files matching"));
    });

    it("buildPrompt excludes rules section when no rules", async () => {
      const { buildPrompt } = await import("../../src/review/prompts/builder.ts");
      const chunk = {
        filePath: "src/index.ts",
        fileType: "typescript",
        raw: "+ const x = 1;\n",
        additions: ["const x = 1;"],
        deletions: [],
        isNewFile: false,
        isDeleted: false,
      };

      // biome-ignore lint/suspicious/noExplicitAny: test fixture
      const { prompt: prompt2 } = buildPrompt(chunk as any);

      assert.ok(!prompt2.includes("<repo_rules>"));
      assert.ok(!prompt2.includes("Repository Rules"));
    });
  });
});
