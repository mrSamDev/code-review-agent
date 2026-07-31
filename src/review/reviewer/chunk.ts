import type { Redis } from "ioredis";
import type { Db } from "@/db/client";
import type { LLMClient } from "@/lib/llm/client";
import { categorizeError } from "@/observability/error-categories";
import { createChildLogger } from "@/observability/logger";
import { llmLatencyMs } from "@/observability/metrics";
import type { DiffChunk } from "@/review/diff-types";
import { filterFindings } from "@/review/agent/utils";
import { parseResponse, type ReviewComment } from "@/review/parse-response";
import { buildPrompt, type PromptMetrics } from "@/review/prompts/builder";
import { buildCacheKey, type CacheKey } from "@/review/reviewer/cache";
import { recordLlmCall } from "@/review/reviewer/telemetry";
import { StageError } from "@/review/stage";
import { saveToCache } from "@/utils/response-cache";
import type { LLMResponse } from "@/lib/llm/types";
import type { StageResult } from "@/utils/result";
import type { SemaphoreContract } from "@/utils/semaphore";

const logger = createChildLogger({ component: "review" });

import type { PlatformClient } from "@/platform/types";
import { ReviewAgent } from "@/review/agent/agent";
import { getFullFileTool } from "@/review/agent/tools/get-full-file";
import { getRulesTool } from "@/review/agent/tools/get-rules";
import { queryMemoryTool } from "@/review/agent/tools/query-memory";
import { searchCodebaseTool } from "@/review/agent/tools/search-codebase";
import { submitFindingsTool } from "@/review/agent/tools/submit-findings";
import type { BudgetTracker } from "@/review/budget";

const AGENT_TOOLS = [getFullFileTool, getRulesTool, queryMemoryTool, searchCodebaseTool, submitFindingsTool];

export async function agentReviewChunk(
  db: Db,
  redis: Redis,
  llm: LLMClient,
  platform: PlatformClient,
  semaphore: SemaphoreContract | undefined,
  chunk: DiffChunk,
  chunkIndex: number,
  repo: string,
  commitHash: string,
  memoryItemsUsed: number = 0,
  budgetTracker?: BudgetTracker,
  fallbackLlm?: LLMClient
): Promise<ChunkReviewResult> {
  logger.debug({ filePath: chunk.filePath }, "Agent review chunk");

  const agent = new ReviewAgent(
    { llm, db, redis, platform, semaphore },
    AGENT_TOOLS,
    budgetTracker
  );
  const result = await agent.reviewChunk(chunk, commitHash, repo);

  await recordLlmCall(db, {
    chunk,
    chunkIndex,
    model: llm.providerName,
    inputTokens: result.metrics.inputTokens,
    outputTokens: result.metrics.outputTokens,
    latencyMs: result.metrics.latencyMs,
    success: result.comments.length > 0 || !result.degraded,
    findingsCount: result.comments.length,
    promptVersion: "agent",
    memoryItemsUsed,
  });

  if (result.degraded) {
    if (fallbackLlm) {
      logger.warn({ filePath: chunk.filePath }, "Agent degraded; retrying with GROQ fallback");
      return reviewChunk(db, redis, fallbackLlm, semaphore, chunk, chunkIndex, undefined, undefined, memoryItemsUsed);
    }
    return { ok: false, error: new StageError("agentReviewChunk", "LLM call failed or timed out") };
  }

  return { ok: true, data: { comments: result.comments } };
}

export type ChunkReviewResult = StageResult<{ comments: ReviewComment[] }, StageError>;

export async function reviewChunk(
  db: Db,
  redis: Redis,
  llm: LLMClient,
  semaphore: SemaphoreContract | undefined,
  chunk: DiffChunk,
  chunkIndex: number,
  rulesText?: string,
  memoryContext?: string,
  memoryItemsUsed: number = 0,
  fallbackLlm?: LLMClient
): Promise<ChunkReviewResult> {
  if (!chunk?.filePath) {
    return { ok: false, error: new StageError("reviewChunk", "chunk or filePath is missing") };
  }

  const { prompt, metrics } = buildPrompt(chunk, rulesText, memoryContext);
  const cacheKey = buildCacheKey(chunk, rulesText);

  logPromptBuilt(chunk, metrics, llm.providerName);

  const startTime = Date.now();
  const response = await callLlmWithRetry(llm, semaphore, prompt, chunk, fallbackLlm);

  if (!response.ok) {
    await handleLlmFailure(db, chunk, chunkIndex, metrics, startTime, response.error, memoryItemsUsed);
    return { ok: false, error: response.error };
  }

  const result = await processLlmResponse(
    db, redis, chunk, chunkIndex, response.data, metrics, startTime, cacheKey, memoryItemsUsed, prompt
  );
  return result;
}

function logPromptBuilt(
  chunk: DiffChunk,
  metrics: PromptMetrics,
  model: string,
): void {
  logger.info(
    {
      filePath: chunk.filePath,
      promptVersion: metrics.version,
      promptTokens: metrics.tokenCount,
      injectedRules: metrics.injectedRules,
    },
    "Built review prompt"
  );

  logger.debug(
    { filePath: chunk.filePath, promptTokens: metrics.tokenCount, model },
    "Review prompt built"
  );
}

async function callLlmWithRetry(
  llm: LLMClient,
  semaphore: SemaphoreContract | undefined,
  prompt: string,
  chunk: DiffChunk,
  fallbackLlm?: LLMClient,
): Promise<{ ok: true; data: LLMResponse } | { ok: false; error: StageError }> {
  try {
    const chatCall = () => llm.chat([{ role: "user", content: prompt }]);
    const response = await (semaphore ? semaphore.with(chatCall) : chatCall());
    return { ok: true, data: response };
  } catch (llmError) {
    const message = (llmError as Error).message;
    if (fallbackLlm) {
      logger.warn({ filePath: chunk.filePath }, "Primary LLM failed; retrying with GROQ fallback");
      return callLlmWithRetry(fallbackLlm, semaphore, prompt, chunk);
    }
    return { ok: false, error: new StageError("reviewChunk", message) };
  }
}

async function handleLlmFailure(
  db: Db,
  chunk: DiffChunk,
  chunkIndex: number,
  metrics: PromptMetrics,
  startTime: number,
  error: StageError,
  memoryItemsUsed: number,
): Promise<void> {
  const latencyMs = Date.now() - startTime;
  logger.error({ filePath: chunk.filePath, err: error.message }, "Failed to review chunk");
  await recordLlmCall(db, {
    chunk,
    chunkIndex,
    model: "unknown",
    inputTokens: metrics.tokenCount,
    outputTokens: 0,
    latencyMs,
    success: false,
    findingsCount: 0,
    promptVersion: metrics.version,
    errorCategory: categorizeError(error),
    memoryItemsUsed,
  });
}

async function processLlmResponse(
  db: Db,
  redis: Redis,
  chunk: DiffChunk,
  chunkIndex: number,
  response: LLMResponse,
  metrics: PromptMetrics,
  startTime: number,
  cacheKey: CacheKey,
  memoryItemsUsed: number,
  prompt: string,
): Promise<ChunkReviewResult> {
  const latencyMs = Date.now() - startTime;
  const raw = response.content;
  const inputTokens = response.usage?.promptTokens ?? metrics.tokenCount;
  const outputTokens = response.usage?.completionTokens ?? 0;
  const model = response.model ?? "unknown";

  logger.debug({ model, latencyMs, inputTokens, outputTokens }, "LLM response received");
  llmLatencyMs.observe({ provider: "unknown", model }, latencyMs);

  const parsed = parseResponse(raw, chunk.filePath);
  if (!parsed.ok) {
    logger.warn({ filePath: chunk.filePath, preview: parsed.cleaned.slice(0, 200) }, "LLM response parse failed");
    await recordLlmCall(db, {
      chunk,
      chunkIndex,
      model,
      inputTokens,
      outputTokens,
      latencyMs,
      success: false,
      findingsCount: 0,
      promptVersion: metrics.version,
      errorCategory: "llm_schema_error",
      memoryItemsUsed,
    });
    return { ok: false, error: parsed.error };
  }

  const validatedComments = filterFindings(parsed.comments, chunk);

  await recordLlmCall(db, {
    chunk,
    chunkIndex,
    model,
    inputTokens,
    outputTokens,
    latencyMs,
    success: true,
    findingsCount: validatedComments.length,
    promptVersion: metrics.version,
    memoryItemsUsed,
  });

  await saveToCache(redis, cacheKey, prompt, raw, inputTokens);

  return { ok: true, data: { comments: validatedComments } };
}
