import type { Redis } from "ioredis";
import type { Db } from "@/db/client";
import type { LLMClient } from "@/lib/llm/client";
import { retrieveSimple } from "@/memory/retrieval/simple";
import { getLogger } from "@/observability/logger";
import { emitEvent } from "@/observability/runtime-events";
import type { DiffChunk } from "@/review/diff-types";
import type { RetrievalResult } from "@/review/pipeline-types";

const logger = getLogger();


export interface HybridRetrievalOptions {
  repo: string;
  authorId: string | null;
  chunks: DiffChunk[];
  tokenCap: number;
  includeStatuses: Array<"shadow" | "active" | "retired">;
  prId: string;
}

export interface HybridRetrievalResult {
  retrievalResult: RetrievalResult;
  source: "hybrid_retrieval";
}


/**
 * Retrieve memory context: simple SQL query, no embeddings, no pipeline.
 * Replaces the old 6-tier hybrid retrieval (embeddings + reranking + dedup + clustering).
 *
 * Excludes dismissed findings (negative learning signal).
 * Truncates by chars to tokenCap.
 */
export async function retrieveContextHybrid(
  db: Db,
  _redis: Redis,
  _llm: LLMClient,
  options: HybridRetrievalOptions
): Promise<HybridRetrievalResult> {
  const startTime = Date.now();
  const { repo, chunks, tokenCap, prId } = options;

  const queryPaths = chunks.map((c) => c.filePath);

  const contextText = await retrieveSimple(db, repo, queryPaths, 20);

  // Simple char-based truncation (~4 chars per token)
  const maxChars = tokenCap * 4;
  const memoryContext =
    contextText.length > maxChars
      ? `${contextText.slice(0, maxChars)}\n[...truncated]`
      : contextText;

  const contextTokenCount = Math.ceil(memoryContext.length / 4);
  const latencyMs = Date.now() - startTime;

  logger.info(
    {
      prId,
      repo,
      latencyMs,
      contextTokenCount,
      truncationPct: tokenCap > 0 ? Math.round((contextTokenCount / tokenCap) * 100) : 0,
    },
    "Simple retrieval completed"
  );

  emitEvent({
    type: "memory_retrieved",
    metadata: {
      atomCount: 0,
      tokenCount: contextTokenCount,
      retrievalLatencyMs: latencyMs,
    },
  });

  return {
    retrievalResult: {
      memoryContext,
      retrievalSource: "hybrid_retrieval",
      patternCount: 0,
      clusterCount: 0,
      rejectedItems: [],
      contextTokenCount,
    },
    source: "hybrid_retrieval",
  };
}
