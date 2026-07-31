import { githubRequest } from "@/api/github/client";
import { createChildLogger } from "@/observability/logger";
import type { InlineCommentTarget, PlatformComment } from "@/platform/types";
import { paginate } from "./paginate.ts";

const logger = createChildLogger({ component: "github-comments" });

interface GHComment {
  id: number;
  body: string;
  path?: string;
  line?: number;
  commit_id?: string;
  user?: { login: string };
}

function toPlatformComment(c: GHComment): PlatformComment {
  return {
    id: c.id,
    content: { raw: c.body },
    inline: c.path != null && c.line != null ? { path: c.path, to: c.line } : undefined,
  };
}

export async function createComment(repo: string, prId: number, content: string): Promise<unknown> {
  logger.info({ repo, prId }, "Posting general comment");
  const result = await githubRequest("POST", `/repos/${repo}/issues/${prId}/comments`, {
    body: content,
  });
  logger.info({ repo, prId }, "General comment posted");
  return result;
}

export async function createInlineComment(
  repo: string,
  prId: number,
  target: InlineCommentTarget,
  content: string
): Promise<unknown> {
  logger.info({ repo, prId, path: target.path, line: target.line }, "Posting inline comment");
  const result = await githubRequest("POST", `/repos/${repo}/pulls/${prId}/comments`, {
    body: content,
    commit_id: target.commitSha,
    path: target.path,
    line: target.line,
    side: target.side ?? "RIGHT",
  });
  logger.info({ repo, prId, path: target.path, line: target.line }, "Inline comment posted");
  return result;
}

export async function listComments(repo: string, prId: number): Promise<PlatformComment[]> {
  const raw = await paginate<GHComment>(`/repos/${repo}/issues/${prId}/comments`);
  return raw.map(toPlatformComment);
}

export async function listReviewComments(repo: string, prId: number): Promise<PlatformComment[]> {
  const raw = await paginate<GHComment>(`/repos/${repo}/pulls/${prId}/comments`);
  return raw.map(toPlatformComment);
}
