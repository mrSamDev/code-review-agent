import type { Redis } from "ioredis";
import { getConfig } from "@/config";
import type { Db } from "@/db/client";
import type { LLMClient } from "@/lib/llm/client";
import { createChildLogger } from "@/observability/logger";
import { reviewChunkErrorsTotal } from "@/observability/metrics";
import type { PlatformClient } from "@/platform/types";
import { BudgetTracker, DEFAULT_REVIEW_BUDGET } from "@/review/budget";
import { aggregateResults } from "@/review/comment-post";
import type { DiffChunk } from "@/review/diff-types";
import type { ReviewStageResult } from "@/review/pipeline-types";
import { filterLowConfidence } from "@/review/pure-stages";
import { agentReviewChunk, type ChunkReviewResult, reviewChunk } from "@/review/reviewer";
import type { StageError } from "@/review/stage";
import { asyncPool } from "@/utils/async-pool";
import type { AsyncStageResult } from "@/utils/result";
import type { SemaphoreContract } from "@/utils/semaphore";

const logger = createChildLogger({ component: "pipeline" });

const FILTER_LOW_CONFIDENCE = true;

export interface ReviewChunksStageParams {
  db: Db;
  redis: Redis;
  llm: LLMClient;
  fallbackLlm?: LLMClient;
  semaphore: SemaphoreContract | undefined;
  platform: PlatformClient;
  chunks: DiffChunk[];
  rulesText: string;
  memoryContext: string;
  concurrency: number;
  memoryItemsUsed?: number;
  repo: string;
  commitHash: string;
}

export async function reviewChunksStage(
  params: ReviewChunksStageParams
): AsyncStageResult<ReviewStageResult, StageError> {
  const {
    db,
    redis,
    llm,
    fallbackLlm,
    semaphore,
    platform,
    chunks,
    rulesText,
    memoryContext,
    concurrency,
    memoryItemsUsed = 0,
    repo,
    commitHash,
  } = params;
  const useAgent = getConfig().AGENT_REVIEW;
  logger.info({ useAgent }, "Agent mode flag");

  const budgetTracker = useAgent ? new BudgetTracker(DEFAULT_REVIEW_BUDGET) : undefined;

  const results: ChunkReviewResult[] = await asyncPool(chunks, concurrency, async (chunk, i) => {
    let result: ChunkReviewResult;
    if (useAgent) {
      if (!llm.supportsTools()) {
        logger.info(
          { model: llm.providerName },
          "Agent mode unavailable, falling back to one-shot"
        );
        result = await reviewChunk(
          db,
          redis,
          llm,
          semaphore,
          chunk,
          i,
          rulesText || undefined,
          memoryContext || undefined,
          memoryItemsUsed,
          fallbackLlm
        );
      } else {
        result = await agentReviewChunk(
          db,
          redis,
          llm,
          platform,
          semaphore,
          chunk,
          i,
          repo,
          commitHash,
          memoryItemsUsed,
          budgetTracker,
          fallbackLlm
        );
      }
    } else {
      result = await reviewChunk(
        db,
        redis,
        llm,
        semaphore,
        chunk,
        i,
        rulesText || undefined,
        memoryContext || undefined,
        memoryItemsUsed,
        fallbackLlm
      );
    }
    if (!result.ok) {
      logger.error(
        { filePath: chunk.filePath, error: result.error.message },
        "Chunk review failed"
      );
      reviewChunkErrorsTotal.inc();
    }
    return result;
  });

  const { comments: allComments, chunkErrors } = aggregateResults(results);

  if (chunkErrors > 0) {
    logger.warn(
      {
        totalChunks: chunks.length,
        errors: chunkErrors,
        findings: allComments.length,
      },
      "Chunk review completed with errors"
    );
  }

  const { filtered: filteredComments, removed } = filterLowConfidence(
    allComments,
    FILTER_LOW_CONFIDENCE
  );

  if (removed > 0) {
    logger.info(
      {
        total: allComments.length,
        removed,
        remaining: filteredComments.length,
      },
      "Filtered low-confidence findings"
    );
  }

  return { ok: true, data: { comments: filteredComments, chunkErrors } };
}
