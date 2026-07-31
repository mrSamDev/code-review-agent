import type { Db } from "@/db/client";
import { emitEvent } from "@/observability/runtime-events";
import type { DiffChunk } from "@/review/diff-types";
import { recordReviewTelemetry } from "@/review/telemetry";

export interface TelemetryOpts {
  chunk: DiffChunk;
  chunkIndex: number;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  success: boolean;
  findingsCount: number;
  promptVersion: string;
  errorCategory?: string;
  memoryItemsUsed: number;
}

export async function recordLlmCall(db: Db, opts: TelemetryOpts): Promise<void> {
  emitEvent({
    type: "llm_call",
    metadata: {
      chunkIndex: opts.chunkIndex,
      model: opts.model,
      inputTokens: opts.inputTokens,
      outputTokens: opts.outputTokens,
      latencyMs: opts.latencyMs,
      success: opts.success,
      errorCategory: opts.errorCategory ?? null,
    },
  });

  await recordReviewTelemetry(db, {
    chunk: opts.chunk,
    chunkIndex: opts.chunkIndex,
    model: opts.model,
    inputTokens: opts.inputTokens,
    outputTokens: opts.outputTokens,
    latencyMs: opts.latencyMs,
    success: opts.success,
    findingsCount: opts.findingsCount,
    promptVersion: opts.promptVersion,
    errorCategory: opts.errorCategory,
    memoryItemsUsed: opts.memoryItemsUsed,
  });
}
