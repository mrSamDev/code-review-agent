// Platform-agnostic types for PR review system.
// Bitbucket, GitHub, GitLab all map into these interfaces.

export type PlatformName = "bitbucket" | "github";

/**
 * Review request flowing from webhook → queue → pipeline.
 * Flat prId/repo matches all PlatformClient method signatures.
 */
export interface ReviewRequest {
  prId: number;
  repo: string;
  authorAccountId: string;
  authorName: string;
  authorId?: string;
  diffHref: string;
  commitHash: string;
  eventKey: string;
}

export interface InlineCommentTarget {
  commitSha?: string;
  path: string;
  line: number;
  side?: "LEFT" | "RIGHT";
}

export interface PlatformComment {
  id: number | string;
  content?: { raw?: string };
  inline?: { path?: string; to?: number };
}

export interface ReviewComment {
  id?: string;
  filePath: string;
  lineNumber: number;
  severity: "error" | "warning" | "suggestion";
  confidence: "high" | "medium" | "low";
  patternType: string;
  evidence: string;
  comment: string;
}

export interface CodeSearchResult {
  path: string;
  lineNumber: number;
  line: string;
}

export interface PRReviewResult {
  prId: number;
  repo: string;
  totalChunks: number;
  reviewedChunks: number;
  comments: ReviewComment[];
  skippedFiles: string[];
  commentsPosted: number;
  reviewerAssigned: boolean;
  chunkErrors: number;
}

/** Platform adapter contract. */
export interface PlatformClient {
  searchCodeAtCommit(
    repo: string,
    commitHash: string,
    pattern: string,
    glob?: string,
    maxResults?: number
  ): Promise<CodeSearchResult[]>;
  fetchFileAtCommit(repo: string, path: string, commitHash: string): Promise<string>;
  fetchDiff(diffHref: string): Promise<string>;
  getPRDetails(repo: string, prId: number): Promise<unknown>;
  createInlineComment(
    repo: string,
    prId: number,
    target: InlineCommentTarget,
    content: string
  ): Promise<unknown>;
  createComment(repo: string, prId: number, content: string): Promise<unknown>;
  listComments(repo: string, prId: number): Promise<PlatformComment[]>;
  assignPR(repo: string, prId: number, accountId: string): Promise<unknown>;
  updatePRStatus(
    repo: string,
    commitHash: string,
    options: {
      state: "SUCCESSFUL" | "FAILED" | "INPROGRESS";
      key: string;
      name: string;
      description: string;
      prId: number;
    }
  ): Promise<unknown>;
}

/** Lightweight webhook payload — adapter output before enqueue */
export interface WebhookPayload {
  platform: PlatformName;
  prId: number;
  repo: string;
  authorAccountId: string;
  authorName: string;
  commitHash: string;
  diffHref: string;
  eventKey: string;
  delivery?: string;
}
