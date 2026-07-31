import type { Db } from "@/db/client";
import type { PlatformClient } from "@/platform/types";
import { postComments, postSummary } from "@/review/comment-post";
import type { ReviewRequest } from "@/review/diff-fetch";
import type { ReviewComment } from "@/review/parse-response";
import type { PersistStageResult, RetrievalResult } from "@/review/pipeline-types";
import type { SemaphoreContract } from "@/utils/semaphore";

export interface PersistAndPostStageParams {
  platform: PlatformClient;
  comments: ReviewComment[];
  request: ReviewRequest;
  retrievalResult: RetrievalResult;
  totalFiles: number;
  totalComments: number;
  memoryStrategy: string | null;
  db: Db;
  semaphore: SemaphoreContract;
}

export async function persistAndPostStage(
  params: PersistAndPostStageParams
): Promise<PersistStageResult> {
  const { platform, comments, request, totalFiles, totalComments, memoryStrategy, db, semaphore } =
    params;

  const { posted } = await postComments(
    platform,
    comments,
    request.repo,
    request.prId,
    request.commitHash,
    request.authorId,
    memoryStrategy,
    db,
    semaphore
  );

  await postSummary(platform, comments, totalComments, totalFiles, request.repo, request.prId);

  return { commentsPosted: posted };
}
