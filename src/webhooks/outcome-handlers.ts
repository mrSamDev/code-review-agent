import type { DatabaseContext } from "@/contexts/database-context";
import {
  handleCommentCreated,
  handleCommentDeleted,
  handleCommentResolved,
} from "@/webhooks/comment-handler";

interface OutcomeEvent {
  repo: string;
  prId: number;
  commentId?: number;
  filePath?: string;
  lineNumber?: number;
  author?: string;
  content?: string;
  resolver?: string;
}

export function createOutcomeHandlers(
  dbCtx: DatabaseContext
): Record<string, (event: OutcomeEvent) => Promise<void>> {
  return {
    "pullrequest:comment_created": (e) =>
      handleCommentCreated(dbCtx.httpDb, {
        repo: e.repo,
        prId: e.prId,
        commentId: e.commentId,
        filePath: e.filePath,
        lineNumber: e.lineNumber,
        author: e.author ?? "unknown",
        content: e.content,
      }),
    "pullrequest:comment_resolved": (e) =>
      handleCommentResolved(dbCtx.httpDb, {
        repo: e.repo,
        prId: e.prId,
        commentId: e.commentId,
        resolver: e.resolver ?? "unknown",
      }),
    "pullrequest:comment_deleted": (e) =>
      handleCommentDeleted(dbCtx.httpDb, {
        repo: e.repo,
        prId: e.prId,
        commentId: e.commentId,
      }),
  };
}

export type { OutcomeEvent };
