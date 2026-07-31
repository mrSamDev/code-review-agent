import { createChildLogger } from "@/observability/logger";
import type { PlatformClient } from "@/platform/types";
import { fetchAndParseDiff, type ReviewRequest } from "@/review/diff-fetch";
import type { DiffStageResult } from "@/review/pipeline-types";
import { classifyChunks } from "@/review/pure-stages";
import { StageError } from "@/review/stage";
import type { AsyncStageResult } from "@/utils/result";

const _logger = createChildLogger({ component: "pipeline" });

export interface FetchDiffStageParams {
  platform: PlatformClient;
  request: ReviewRequest;
}

export async function fetchDiffStage(
  params: FetchDiffStageParams
): AsyncStageResult<DiffStageResult, StageError> {
  const { platform, request } = params;
  try {
    const chunks = await fetchAndParseDiff(platform, request.diffHref);
    const { reviewable, skipped } = classifyChunks(chunks);
    return { ok: true, data: { chunks, reviewable, skipped } };
  } catch (err) {
    return { ok: false, error: new StageError("fetchDiff", (err as Error).message) };
  }
}
