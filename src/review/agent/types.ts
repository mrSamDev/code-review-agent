import type { Redis } from "ioredis";
import type { z } from "zod";
import type { Db } from "@/db/client";
import type { LLMClient } from "@/lib/llm/client";
import type { PlatformClient } from "@/platform/types";
import type { DiffChunk } from "@/review/diff-types";
import type { SemaphoreContract } from "@/utils/semaphore";

export interface Tool {
  name: string;
  description: string;
  parameters: z.ZodSchema;
  execute(args: unknown, ctx: ToolContext): Promise<string>;
}

export interface ToolContext {
  repo: string;
  commitHash: string;
  chunk: DiffChunk;
  db: Db;
  redis: Redis;
  llm: LLMClient;
  platform: PlatformClient;
}

export interface AgentDeps {
  llm: LLMClient;
  db: Db;
  redis: Redis;
  platform: PlatformClient;
  semaphore?: SemaphoreContract;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  toolCallId: string;
  content: string;
}

export interface AgentMessage {
  role: "user" | "assistant" | "tool" | "system";
  content?: string;
  tool_calls?: ToolCall[];
  tool_result?: ToolResult;
}

export interface AgentResponse {
  content: string;
  tool_calls?: ToolCall[];
}

export interface ToolCallRecord {
  toolName: string;
  callId: string;
  resultBytes: number;
  resultTokens: number;
  wasReferenced: boolean;
  latencyMs: number;
  args?: Record<string, unknown>;
}

export interface AgentBounds {
  maxIterations: number;
  maxToolCallsTotal: number;
  maxGetFullFileCalls: number;
  maxQueryMemoryCalls: number;
  maxSearchCodebaseCalls: number;
  maxToolResultTokens: number;
  maxFileBytes: number;
  maxTotalTokens?: number;
  maxLatencyMs?: number;
}

export interface AgentMetrics {
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  llmCalls: number;
}
