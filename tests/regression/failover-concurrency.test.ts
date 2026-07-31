import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FailoverProvider } from "../../src/lib/llm/failover-provider.ts";
import type { LLMConfig, LLMMessage, LLMProvider, LLMResponse } from "../../src/lib/llm/types.ts";

function mockProvider(name: string, delayMs: number): LLMProvider {
  return {
    name: () => name,
    healthCheck: async () => true,
    supportsTools: () => false,
    chat: async (_messages: LLMMessage[], _cfg?: LLMConfig): Promise<LLMResponse> => {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      return {
        content: `ok-${name}`,
        model: "test",
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      };
    },
  };
}

describe("failover concurrency", () => {
  it("allows parallel chat calls (no mutex)", async () => {
    const primary = mockProvider("primary", 50);
    const fallback = mockProvider("fallback", 50);

    const provider = new FailoverProvider({ primary, fallback });

    const start = Date.now();
    const calls = Array.from({ length: 10 }, () =>
      provider.chat([{ role: "user", content: "hi" }])
    );
    await Promise.all(calls);
    const elapsed = Date.now() - start;

    assert.ok(elapsed < 200, `Expected <200ms (parallel), got ${elapsed}ms (serial?)`);
  });

  it("falls back to secondary when primary fails", async () => {
    let primaryCalled = false;
    const primary = {
      name: () => "primary",
      healthCheck: async () => true,
      supportsTools: () => false,
      chat: async (): Promise<LLMResponse> => {
        primaryCalled = true;
        throw new Error("Primary unavailable");
      },
    };
    const fallback = mockProvider("fallback", 10);

    const provider = new FailoverProvider({ primary, fallback });

    const result = await provider.chat([{ role: "user", content: "hi" }]);
    assert.ok(primaryCalled, "Primary should have been called");
    assert.equal(result.content, "ok-fallback");
    assert.ok(provider.isUsingFallback(), "Should have switched to fallback");
  });

  it("recovers to primary when primary becomes healthy", async () => {
    let primaryHealthy = false;
    const primary = {
      name: () => "primary",
      healthCheck: async () => primaryHealthy,
      supportsTools: () => false,
      chat: async (): Promise<LLMResponse> => {
        if (!primaryHealthy) throw new Error("Primary unavailable");
        return {
          content: "ok-primary",
          model: "test",
          usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        };
      },
    };
    const fallback = mockProvider("fallback", 10);

    const provider = new FailoverProvider({
      primary,
      fallback,
      healthCheckIntervalMs: 50,
    });

    const first = await provider.chat([{ role: "user", content: "hi" }]);
    assert.equal(first.content, "ok-fallback");
    assert.ok(provider.isUsingFallback(), "Should have switched to fallback");

    primaryHealthy = true;
    await new Promise((r) => setTimeout(r, 100));

    const healthy = await provider.healthCheck();
    assert.ok(healthy, "Health check should pass");
    assert.ok(!provider.isUsingFallback(), "Should have switched back to primary");

    const second = await provider.chat([{ role: "user", content: "hi" }]);
    assert.equal(second.content, "ok-primary");
  });

  it("both providers fail throws error", async () => {
    const primary = {
      name: () => "primary",
      healthCheck: async () => false,
      supportsTools: () => false,
      chat: async (): Promise<LLMResponse> => {
        throw new Error("Primary down");
      },
    };
    const fallback = {
      name: () => "fallback",
      healthCheck: async () => false,
      supportsTools: () => false,
      chat: async (): Promise<LLMResponse> => {
        throw new Error("Fallback down");
      },
    };

    const provider = new FailoverProvider({ primary, fallback });

    await assert.rejects(() => provider.chat([{ role: "user", content: "hi" }]), {
      message: "Fallback down",
    });
  });
});
