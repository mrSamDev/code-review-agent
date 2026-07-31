import { createChildLogger } from "@/observability/logger";
import type { PlatformClient } from "@/platform/types";
import type { ReviewComment } from "@/review/parse-response";
import { updateReviewStatus } from "@/review/review-status";

const logger = createChildLogger({ component: "review" });

export interface SetBuildStatusStageParams {
  platform: PlatformClient;
  repo: string;
  commitHash: string;
  comments: ReviewComment[];
  errorReason?: string;
  prId?: number;
  postedCount?: number;
}

export async function setBuildStatusStage(params: SetBuildStatusStageParams): Promise<void> {
  const { platform, repo, commitHash, comments, errorReason, prId, postedCount } = params;

  if (!prId) {
    logger.warn("setBuildStatusStage called without prId; skipping build status update");
    return;
  }
  const hasErrors = !!errorReason || comments.some((c) => c.severity === "error");
  const count = postedCount ?? comments.length;
  try {
    await updateReviewStatus(platform, repo, commitHash, hasErrors, count, prId);
  } catch (err) {
    logger.warn({ err }, "Build status update failed (non-critical)");
  }
}
