import { HTTPError } from "ky";
import { createChildLogger } from "@/observability/logger";
import type { InlineCommentTarget } from "@/platform/types";
import { type BitbucketComment, bitbucketRequest, FAST_TIMEOUT } from "../client.ts";

const logger = createChildLogger({ component: "bitbucket-comments" });

interface BitbucketCommentPage {
  values: BitbucketComment[];
  next?: string;
}

export async function createInlineComment(
  repo: string,
  prId: number,
  target: InlineCommentTarget,
  content: string
): Promise<unknown> {
  const filePath = target.path.replace(/^[ab]\//, "");
  const lineNumber = target.line;

  logger.info({ repo, prId, filePath, lineNumber }, "Posting inline comment");
  const result = await bitbucketRequest(
    "POST",
    `/repositories/${repo}/pullrequests/${prId}/comments`,
    {
      content: { raw: content },
      inline: { path: filePath, to: lineNumber },
    }
  );
  logger.info({ repo, prId, filePath, lineNumber }, "Inline comment posted");
  return result;
}

export async function createComment(repo: string, prId: number, content: string): Promise<unknown> {
  logger.info({ repo, prId }, "Posting general comment");
  const result = await bitbucketRequest(
    "POST",
    `/repositories/${repo}/pullrequests/${prId}/comments`,
    {
      content: { raw: content },
    }
  );
  logger.info({ repo, prId }, "General comment posted");
  return result;
}

export async function listComments(repo: string, prId: number): Promise<BitbucketComment[]> {
  const results: BitbucketComment[] = [];
  let url: string | null = `/repositories/${repo}/pullrequests/${prId}/comments?pagelen=100`;

  while (url) {
    const page: BitbucketCommentPage = await bitbucketRequest<BitbucketCommentPage>(
      "GET",
      url,
      undefined,
      undefined,
      FAST_TIMEOUT
    );
    if (page.values) {
      results.push(...page.values);
    }
    url = page.next ?? null;
  }

  return results;
}

export async function getComment(
  repo: string,
  prId: number,
  commentId: string
): Promise<{ resolved?: boolean; deleted?: boolean; replies?: unknown[] } | undefined> {
  const res = await bitbucketRequest<
    { resolved?: boolean; deleted?: boolean; replies?: unknown[] } & Record<string, unknown>
  >(
    "GET",
    `/repositories/${repo}/pullrequests/${prId}/comments/${commentId}`,
    undefined,
    undefined,
    FAST_TIMEOUT
  ).catch((err) => {
    if (err instanceof HTTPError && err.response.status === 404) {
      return undefined;
    }
    throw err;
  });
  return res;
}
