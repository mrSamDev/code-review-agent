import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Db } from "@/db/client";
import type { LLMConfig, LLMMessage, LLMProvider, LLMResponse } from "@/lib/llm/types";
import type { PlatformClient } from "@/platform/types";
import { ReviewAgent } from "@/review/agent/agent";
import { AgentBoundsTracker } from "@/review/agent/bounds";
import type { AgentBounds, Tool } from "@/review/agent/types";
import type { DiffChunk } from "@/review/diff-types";

const mockChunk: DiffChunk = {
  filePath: "src/app.ts",
  fileType: "ts",
  isNew: false,
  isDeleted: false,
  hunks: [
    {
      header: "@@ -1,5 +1,5 @@",
      newStart: 1,
      lines: [
        { type: "context", content: 'import express from "express";', lineNumber: 1 },
        { type: "context", content: "", lineNumber: 2 },
        { type: "remove", content: "async function boot() {", lineNumber: 3 },
        { type: "add", content: "function boot() {", lineNumber: 3 },
        { type: "context", content: "  const app = express();", lineNumber: 4 },
        { type: "context", content: "  return app.listen(3000);", lineNumber: 5 },
      ],
    },
  ],
  raw: 'diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,5 +1,5 @@\n import express from "express";\n \n-async function boot() {\n+function boot() {\n   const app = express();\n   return app.listen(3000);\n }\n',
};

const noopTool: Tool = {
  name: "noop",
  description: "Does nothing",
  parameters: z.object({}),
  async execute() {
    return "done";
  },
};

const submitTool: Tool = {
  name: "submit_findings",
  description: "Submit findings",
  parameters: z.object({ findings: z.array(z.any()) }),
  async execute(args: unknown) {
    const { findings } = args as { findings: unknown[] };
    return `Accepted ${findings.length} findings.`;
  },
};

function mockProvider(responses: LLMResponse[]): LLMProvider {
  let i = 0;
  return {
    name: () => "mock",
    supportsTools: () => true,
    healthCheck: async () => true,
    chat: async (_messages: LLMMessage[], _cfg?: LLMConfig): Promise<LLMResponse> => {
      const res = responses[i++];
      if (!res) throw new Error("No more mock responses");
      return res;
    },
  };
}

const mockPlatform: PlatformClient = {
  searchCodeAtCommit: async () => [],
  fetchDiff: async () => "",
  fetchFileAtCommit: async () => "file content",
  getPRDetails: async () => ({}),
  createInlineComment: async () => ({}),
  createComment: async () => ({}),
  listComments: async () => [],
  assignPR: async () => ({}),
  updatePRStatus: async () => ({}),
};

describe("ReviewAgent", () => {
  it("degrades when provider lacks tools", async () => {
    const provider: LLMProvider = {
      name: () => "ollama",
      supportsTools: () => false,
      healthCheck: async () => true,
      chat: async () => ({ content: "", model: "mock" }),
    };

    const agent = new ReviewAgent(
      {
        llm: {
          providerName: "ollama",
          chat: async (m: LLMMessage[], c?: LLMConfig) => provider.chat(m, c),
          supportsTools: () => false,
          healthCheck: async () => true,
        } as unknown as import("@/lib/llm/client").LLMClient,
        db: {} as unknown as Db,
        redis: {} as unknown as Redis,
        platform: mockPlatform,
      },
      [noopTool]
    );

    const result = await agent.reviewChunk(mockChunk, "abc123", "owner/repo");
    assert.equal(result.degraded, true);
    assert.equal(result.comments.length, 0);
    assert.equal(result.metrics.llmCalls, 4);
  });

  it("parses findings from submit_findings tool call", async () => {
    const findings = [
      {
        filePath: "src/app.ts",
        lineNumber: 3,
        severity: "warning",
        confidence: "high",
        patternType: "async_await",
        evidence: "Removed async keyword",
        comment: "Function no longer async but may still use await internally.",
      },
    ];

    const responses: LLMResponse[] = [
      {
        content: "",
        model: "mock",
        tool_calls: [{ id: "call_1", name: "submit_findings", arguments: { findings } }],
      },
    ];

    const provider = mockProvider(responses);
    const agent = new ReviewAgent(
      {
        llm: {
          providerName: "mock",
          chat: async (m: LLMMessage[], c?: LLMConfig) => provider.chat(m, c),
          supportsTools: () => true,
          healthCheck: async () => true,
        } as unknown as import("@/lib/llm/client").LLMClient,
        db: {} as unknown as Db,
        redis: {} as unknown as Redis,
        platform: mockPlatform,
      },
      [submitTool]
    );

    const result = await agent.reviewChunk(mockChunk, "abc123", "owner/repo");
    assert.equal(result.degraded, false);
    assert.equal(result.comments.length, 1);
    assert.equal(result.comments[0].lineNumber, 3);
    assert.equal(result.metrics.llmCalls, 1);
  });

  it("enforces max iterations", async () => {
    const responses: LLMResponse[] = Array.from({ length: 5 }, () => ({
      content: "plain text without tools",
      model: "mock",
    }));

    const provider = mockProvider(responses);
    const agent = new ReviewAgent(
      {
        llm: {
          providerName: "mock",
          chat: async (m: LLMMessage[], c?: LLMConfig) => provider.chat(m, c),
          supportsTools: () => true,
          healthCheck: async () => true,
        } as unknown as import("@/lib/llm/client").LLMClient,
        db: {} as unknown as Db,
        redis: {} as unknown as Redis,
        platform: mockPlatform,
      },
      [submitTool]
    );

    const result = await agent.reviewChunk(mockChunk, "abc123", "owner/repo");
    assert.equal(result.degraded, true);
    assert.equal(result.comments.length, 0);
  });
});

describe("AgentBoundsTracker", () => {
  it("respects total tool call limit", () => {
    const bounds: AgentBounds = {
      maxIterations: 4,
      maxToolCallsTotal: 2,
      maxGetFullFileCalls: 5,
      maxQueryMemoryCalls: 2,
      maxSearchCodebaseCalls: 3,
      maxToolResultTokens: 8000,
      maxFileBytes: 500 * 1024,
    };
    const tracker = new AgentBoundsTracker(bounds);
    assert.ok(tracker.canCallTool("noop"));
    tracker.recordToolCall("noop");
    assert.ok(tracker.canCallTool("noop"));
    tracker.recordToolCall("noop");
    assert.ok(!tracker.canCallTool("noop"));
  });
});
