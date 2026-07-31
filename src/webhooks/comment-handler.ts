import type { Db } from "@/db/client";
import { createChildLogger } from "@/observability/logger";
import { findingsByOutcome } from "@/observability/metrics";
import * as findingsQuery from "@/query/findings";
import * as findingsReadQuery from "@/query/findings-read";
import * as outcomesQuery from "@/query/outcomes";

const logger = createChildLogger({ component: "comment-handler" });

export type OutcomeStatus =
  | "pending"
  | "resolved"
  | "dismissed"
  | "stale"
  | "replied"
  | "inconclusive";

export interface CommentCreatedEvent {
  repo: string;
  prId: number;
  commentId?: number;
  filePath?: string;
  lineNumber?: number;
  author: string;
  content?: string;
}

export interface CommentResolvedEvent {
  repo: string;
  prId: number;
  commentId?: number;
  resolver: string;
}

export interface CommentDeletedEvent {
  repo: string;
  prId: number;
  commentId?: number;
}

/** Writes to finding_outcomes table. */
async function transitionOutcome(
  db: Db,
  findingId: string,
  status: OutcomeStatus,
  user?: string
): Promise<void> {
  try {
    await outcomesQuery.updateOutcomeStatus(db, findingId, status);
    logger.info({ findingId, status, user }, "Outcome transitioned via webhook");
  } catch (err) {
    logger.error(
      { findingId, status, err: (err as Error).message },
      "Failed to transition outcome"
    );
  }
}

export async function handleCommentCreated(db: Db, event: CommentCreatedEvent): Promise<void> {
  const { repo, prId, commentId, filePath, lineNumber, author } = event;

  if (commentId) {
    const finding = await findFindingByCommentId(db, String(commentId));
    if (finding) {
      const status = await getCurrentOutcomeStatus(db, finding.id);
      if (status === "pending" || status === null) {
        await transitionOutcome(db, finding.id, "replied", author);
        findingsByOutcome.inc({ strategy: "webhook", outcome: "replied" });
      }
      return;
    }
  }

  if (filePath && lineNumber) {
    const matches = await findingsReadQuery.selectFindingsByRepoPrFile(
      db,
      repo,
      String(prId),
      filePath,
      5
    );

    for (const match of matches) {
      const status = await getCurrentOutcomeStatus(db, match.id);
      if (status === "pending" || status === null) {
        await transitionOutcome(db, match.id, "replied", author);
        findingsByOutcome.inc({ strategy: "webhook", outcome: "replied" });
      }
    }
  }
}

export async function handleCommentResolved(db: Db, event: CommentResolvedEvent): Promise<void> {
  const { commentId, resolver } = event;

  if (commentId) {
    const finding = await findFindingByCommentId(db, String(commentId));
    if (finding) {
      const status = await getCurrentOutcomeStatus(db, finding.id);
      if (status === "pending" || status === "replied" || status === null) {
        await transitionOutcome(db, finding.id, "resolved", resolver);
        findingsByOutcome.inc({ strategy: "webhook", outcome: "resolved" });
      }
    }
  }
}

export async function handleCommentDeleted(db: Db, event: CommentDeletedEvent): Promise<void> {
  const { commentId } = event;

  if (commentId) {
    const finding = await findFindingByCommentId(db, String(commentId));
    if (finding) {
      const status = await getCurrentOutcomeStatus(db, finding.id);
      if (status === "pending" || status === "replied" || status === null) {
        await transitionOutcome(db, finding.id, "dismissed");
        findingsByOutcome.inc({ strategy: "webhook", outcome: "dismissed" });
      }
    }
  }
}

async function findFindingByCommentId(
  db: Db,
  bitbucketCommentId: string
): Promise<{ id: string } | null> {
  const row = await findingsQuery.getFindingByCommentId(db, bitbucketCommentId);
  return row ? { id: row.id } : null;
}

async function getCurrentOutcomeStatus(db: Db, findingId: string): Promise<OutcomeStatus | null> {
  return outcomesQuery.getOutcomeStatus(db, findingId);
}
