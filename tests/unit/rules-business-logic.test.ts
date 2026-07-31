import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatRule,
  hashPayload,
  RULE_RANK_MAP,
  RULE_TOKEN_CAP,
  type RuleType,
  renderRules,
  validatePayload,
} from "../../src/memory/procedural/rules.ts";

describe("rules business logic", () => {
  describe("hashPayload", () => {
    it("returns consistent hash for same object", () => {
      const payload = { glob: "*.test.ts", reason: "test" };
      const a = hashPayload(payload);
      const b = hashPayload(payload);
      assert.strictEqual(a, b);
    });

    it("returns same hash regardless of key order", () => {
      const a = hashPayload({ reason: "test", glob: "*.test.ts" });
      const b = hashPayload({ glob: "*.test.ts", reason: "test" });
      assert.strictEqual(a, b);
    });

    it("returns different hash for different values", () => {
      const a = hashPayload({ glob: "*.test.ts" });
      const b = hashPayload({ glob: "*.spec.ts" });
      assert.notStrictEqual(a, b);
    });

    it("canonicalizes nested objects", () => {
      const a = hashPayload({ nested: { b: 2, a: 1 } });
      const b = hashPayload({ nested: { a: 1, b: 2 } });
      assert.strictEqual(a, b);
    });

    it("handles arrays consistently", () => {
      const a = hashPayload({ items: ["a", "b"] });
      const b = hashPayload({ items: ["a", "b"] });
      assert.strictEqual(a, b);
    });
  });

  describe("validatePayload", () => {
    it("accepts valid ignore payload", () => {
      const result = validatePayload("ignore", { glob: "*.test.ts" });
      assert.deepStrictEqual(result, { glob: "*.test.ts" });
    });

    it("rejects ignore payload without glob", () => {
      assert.throws(() => validatePayload("ignore", {}), { message: /glob/ });
    });

    it("accepts valid emphasize payload", () => {
      const result = validatePayload("emphasize", { glob: "src/**", pattern: "input" });
      assert.deepStrictEqual(result, { glob: "src/**", pattern: "input" });
    });

    it("rejects emphasize payload without pattern", () => {
      assert.throws(() => validatePayload("emphasize", { glob: "src/**" }), { message: /pattern/ });
    });

    it("accepts valid style payload", () => {
      const result = validatePayload("style", {
        convention: "async/await",
        description: "Use async",
      });
      assert.deepStrictEqual(result, { convention: "async/await", description: "Use async" });
    });

    it("rejects style payload without description", () => {
      assert.throws(() => validatePayload("style", { convention: "async/await" }), {
        message: /description/,
      });
    });

    it("accepts valid scope payload", () => {
      const result = validatePayload("scope", { pathPrefix: "src/billing", reviewDepth: "full" });
      assert.deepStrictEqual(result, { pathPrefix: "src/billing", reviewDepth: "full" });
    });

    it("rejects scope payload with bad depth", () => {
      assert.throws(
        () => validatePayload("scope", { pathPrefix: "src/billing", reviewDepth: "deep" }),
        { message: /reviewDepth/ }
      );
    });

    it("rejects unknown rule type", () => {
      assert.throws(() => validatePayload("unknown" as RuleType, {}), {
        message: /Unknown rule_type/,
      });
    });
  });

  describe("formatRule", () => {
    function makeRule(type: RuleType, payload: object, glob?: string) {
      return {
        id: "123e4567-e89b-12d3-a456-426614174000",
        repo: "test/repo",
        ruleType: type,
        payload,
        payloadHash: "abc123",
        glob: glob ?? null,
        active: true,
        createdBy: null,
        createdAt: new Date(),
        deactivatedAt: null,
        deactivatedBy: null,
      // biome-ignore lint/suspicious/noExplicitAny: test fixture
      } as any;
    }

    it("formats ignore rule", () => {
      const rule = makeRule("ignore", { glob: "*.test.ts", reason: "noisy" });
      assert.strictEqual(formatRule(rule), '- [ignore] Skip files matching "*.test.ts". noisy');
    });

    it("formats ignore rule without reason", () => {
      const rule = makeRule("ignore", { glob: "*.test.ts" });
      assert.strictEqual(formatRule(rule), '- [ignore] Skip files matching "*.test.ts"');
    });

    it("formats emphasize rule", () => {
      const rule = makeRule("emphasize", {
        glob: "src/auth/**",
        pattern: "validation",
        reason: "security",
      });
      assert.strictEqual(
        formatRule(rule),
        '- [emphasize] In "src/auth/**", emphasize "validation". security'
      );
    });

    it("formats style rule", () => {
      const rule = makeRule("style", {
        convention: "async/await",
        description: "Always prefer async/await",
      });
      assert.strictEqual(formatRule(rule), "- [style] async/await: Always prefer async/await");
    });

    it("formats scope rule", () => {
      const rule = makeRule("scope", { pathPrefix: "src/billing", reviewDepth: "full" });
      assert.strictEqual(formatRule(rule), '- [scope] For "src/billing", review depth: full');
    });

    it("falls back to JSON for unknown type", () => {
      const rule = makeRule("custom" as RuleType, { foo: "bar" });
      assert.strictEqual(formatRule(rule), '- [custom] {"foo":"bar"}');
    });
  });

  describe("renderRules", () => {
    // biome-ignore lint/suspicious/noExplicitAny: test helper
    function makeRule(type: RuleType, payload: object, glob?: string): any {
      return {
        id: "123e4567-e89b-12d3-a456-426614174000",
        repo: "test/repo",
        ruleType: type,
        payload,
        payloadHash: "abc123",
        glob: glob ?? null,
        active: true,
        createdBy: null,
        createdAt: new Date(),
        deactivatedAt: null,
        deactivatedBy: null,
      };
    }

    it("returns empty result for empty rules", () => {
      const result = renderRules([]);
      assert.strictEqual(result.text, "");
      assert.strictEqual(result.includedCount, 0);
      assert.strictEqual(result.droppedCount, 0);
      assert.strictEqual(result.includedTokens, 0);
    });

    it("renders a single ignore rule", () => {
      const rules = [makeRule("ignore", { glob: "*.test.ts", reason: "noisy" }, "*.test.ts")];
      const result = renderRules(rules);
      assert.ok(result.text.includes("Repository Rules:"));
      assert.ok(result.text.includes('- [ignore] Skip files matching "*.test.ts"'));
      assert.strictEqual(result.includedCount, 1);
      assert.strictEqual(result.droppedCount, 0);
      assert.ok(result.includedTokens > 0);
    });

    it("sorts rules by type then glob for stable output", () => {
      const rules = [
        makeRule("scope", { pathPrefix: "src/billing", reviewDepth: "full" }),
        makeRule("ignore", { glob: "*.test.ts" }, "*.test.ts"),
        makeRule("emphasize", { glob: "src/**", pattern: "input" }, "src/**"),
      ];
      const result1 = renderRules(rules);
      const result2 = renderRules(rules);
      assert.strictEqual(result1.text, result2.text);
      assert.ok(result1.text.includes("[ignore]"));
      assert.ok(result1.text.includes("[emphasize]"));
      assert.ok(result1.text.includes("[scope]"));
    });

    it("drops rules exceeding 500-token cap and logs warning", () => {
      // biome-ignore lint/suspicious/noExplicitAny: test fixture
      const rules: any[] = [];
      for (let i = 0; i < 50; i++) {
        rules.push(
          makeRule("ignore", { glob: `*.test-${i}.ts`, reason: "a".repeat(100) }, `*.test-${i}.ts`)
        );
      }
      const result = renderRules(rules);
      assert.ok(result.droppedCount > 0);
      assert.ok(result.includedCount < 50);
      assert.ok(result.includedTokens <= RULE_TOKEN_CAP);
    });

    it("assigns correct rank map values", () => {
      assert.strictEqual(RULE_RANK_MAP.ignore, 1000);
      assert.strictEqual(RULE_RANK_MAP.emphasize, 900);
      assert.strictEqual(RULE_RANK_MAP.style, 800);
      assert.strictEqual(RULE_RANK_MAP.scope, 700);
    });

    it("renders all rule types together", () => {
      const rules = [
        makeRule("ignore", { glob: "*.test.ts", reason: "noisy" }, "*.test.ts"),
        makeRule(
          "emphasize",
          { glob: "src/auth/**", pattern: "validation", reason: "security" },
          "src/auth/**"
        ),
        makeRule("style", { convention: "naming", description: "Use camelCase" }),
        makeRule("scope", { pathPrefix: "src/core", reviewDepth: "full" }),
      ];
      const result = renderRules(rules);
      assert.strictEqual(result.includedCount, 4);
      assert.ok(result.text.includes("[ignore]"));
      assert.ok(result.text.includes("[emphasize]"));
      assert.ok(result.text.includes("[style]"));
      assert.ok(result.text.includes("[scope]"));
    });
  });
});
