
import type { Redis } from "ioredis";
import type { Db } from "@/db/client";
import type { LLMClient } from "@/lib/llm/client";
import { getActiveRules, renderRules } from "@/memory/procedural/rules";
import { retrieveContextHybrid } from "@/memory/retrieval/hybrid";
import { createChildLogger } from "@/observability/logger";
import type { DiffChunk } from "@/review/diff-types";
import { EMPTY_RETRIEVAL } from "@/review/pipeline-types";
import { StageError } from "@/review/stage";
import type { AsyncStageResult } from "@/utils/result";

const logger = createChildLogger({ component: "pipeline" });

export interface PrepareContextParams {
  db: Db;
  redis: Redis;
  llm: LLMClient;
  repo: string;
  authorId: string | undefined;
  chunks: DiffChunk[];
  memoryEnabled: boolean;
  prId: string;
}

export interface PrepareContextResult {
  rulesText: string;
  memoryContext: string;
  retrievalResult: import("@/review/pipeline-types").RetrievalResult;
}

export async function prepareContextStage(
  params: PrepareContextParams
): AsyncStageResult<PrepareContextResult, StageError> {
  const { db, redis, llm, repo, authorId, chunks, memoryEnabled, prId } = params;

  if (!repo) {
    return { ok: false, error: new StageError("prepareContext", "repo is required") };
  }

  const [rules, memory] = await Promise.all([
    getActiveRules(db, repo)
      .then((r) => renderRules(r))
      .catch((err: Error) => {
        logger.warn({ err: err.message, repo }, "Rules load failed; proceeding without rules");
        return { text: "" };
      }),
    memoryEnabled
      ? retrieveContextHybrid(db, redis, llm, {
          repo,
          authorId: authorId ?? null,
          chunks,
          tokenCap: 4000,
          includeStatuses: ["active"],
          prId,
        }).catch((err: Error) => {
          logger.warn({ err: err.message, repo }, "Memory load failed; proceeding without memory");
          return { retrievalResult: EMPTY_RETRIEVAL };
        })
      : Promise.resolve({ retrievalResult: EMPTY_RETRIEVAL }),
  ]);

  return {
    ok: true,
    data: {
      rulesText: rules.text,
      memoryContext: memory.retrievalResult.memoryContext,
      retrievalResult: memory.retrievalResult,
    },
  };
}
