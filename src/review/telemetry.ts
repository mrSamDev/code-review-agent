import type { Db } from "@/db/client";
import { createChildLogger } from "@/observability/logger";
import { telemetryFailuresTotal } from "@/observability/metrics";
import { getTraceContext } from "@/observability/trace-context";
import * as llmTelemetryQuery from "@/query/llm-telemetry";
import type { DiffChunk } from "@/review/diff-types";
import { attempt } from "@/utils/result";

const logger = createChildLogger({ component: "review" });

export interface ReviewTelemetryInput {
  chunk: DiffChunk;
  chunkIndex: number;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  success: boolean;
  findingsCount: number;
  promptVersion: string;
  errorCategory?: string | null;
  memoryItemsUsed?: number;
}

export async function recordReviewTelemetry(db: Db, input: ReviewTelemetryInput): Promise<void> {
  const ctx = getTraceContext();
  const [error] = await attempt(async () => {
    await Promise.all([
      llmTelemetryQuery.insertLlmCall(db, {
        traceId: ctx?.traceId,
        reviewId: ctx?.reviewId,
        attemptNumber: ctx?.attemptNumber,
        chunkIndex: input.chunkIndex,
        model: input.model,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        latencyMs: input.latencyMs,
        success: input.success,
        errorCategory: input.errorCategory,
        promptVersion: input.promptVersion,
      }),
      llmTelemetryQuery.insertReviewChunk(db, {
        traceId: ctx?.traceId,
        reviewId: ctx?.reviewId,
        chunkIndex: input.chunkIndex,
        filePath: input.chunk.filePath,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        memoryItemsUsed: input.memoryItemsUsed ?? 0,
        latencyMs: input.latencyMs,
        findingsCount: input.findingsCount,
        success: input.success,
        errorCategory: input.errorCategory,
      }),
    ]);
  });
  if (error) {
    telemetryFailuresTotal.inc();
    logger.error(
      { err: error.message, filePath: input.chunk.filePath },
      "Failed to record LLM telemetry"
    );
  }
}
