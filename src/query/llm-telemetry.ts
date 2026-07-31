import type { Db } from "@/db/client";
import { llmCalls, reviewChunks } from "@/memory/schema";

export interface LlmCallInput {
  traceId?: string;
  reviewId?: string;
  chunkIndex: number;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  latencyMs: number;
  success: boolean;
  errorCategory?: string | null;
  promptVersion?: string;
  attemptNumber?: number;
  metadata?: Record<string, unknown>;
}

export interface ReviewChunkInput {
  traceId?: string;
  reviewId?: string;
  chunkIndex: number;
  filePath: string;
  inputTokens: number;
  outputTokens: number;
  memoryItemsUsed?: number;
  latencyMs: number;
  findingsCount: number;
  success: boolean;
  errorCategory?: string | null;
}

export async function insertLlmCall(db: Db, input: LlmCallInput): Promise<void> {
  await db.insert(llmCalls).values({
    traceId: input.traceId,
    reviewId: input.reviewId,
    chunkIndex: input.chunkIndex,
    model: input.model,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    cacheCreationTokens: input.cacheCreationTokens ?? 0,
    cacheReadTokens: input.cacheReadTokens ?? 0,
    latencyMs: input.latencyMs,
    success: input.success,
    errorCategory: input.errorCategory,
    promptVersion: input.promptVersion,
    attemptNumber: input.attemptNumber,
    metadata: input.metadata ?? {},
  });
}

export async function insertReviewChunk(db: Db, input: ReviewChunkInput): Promise<void> {
  await db.insert(reviewChunks).values({
    traceId: input.traceId,
    reviewId: input.reviewId,
    chunkIndex: input.chunkIndex,
    filePath: input.filePath,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    memoryItemsUsed: input.memoryItemsUsed ?? 0,
    latencyMs: input.latencyMs,
    findingsCount: input.findingsCount,
    success: input.success,
    errorCategory: input.errorCategory,
  });
}
