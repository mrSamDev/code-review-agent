import type { Redis } from "ioredis";

import {
  createComment,
  createInlineComment,
  listComments,
} from "@/api/bitbucket/endpoints/comments";
import {
  assignPR,
  fetchDiff,
  fetchFileAtCommit,
  getPRDetails,
  searchCodeAtCommit,
  updatePRStatus,
} from "@/api/bitbucket/endpoints/pr";
import type { PlatformClient, WebhookPayload } from "@/platform/types";
import type { BBEventKey, BBWebhookPayload } from "@/webhooks/types";

export {
  createComment,
  createInlineComment,
  getComment,
  listComments,
} from "@/api/bitbucket/endpoints/comments";
export {
  assignPR,
  fetchDiff,
  fetchFileAtCommit,
  getPRDetails,
  searchCodeAtCommit,
  updatePRStatus,
} from "@/api/bitbucket/endpoints/pr";

/** DI-ready PlatformClient wrapping Bitbucket's HTTP client. */
export function createBitbucketPlatform(redis?: Redis): PlatformClient {
  return {
    searchCodeAtCommit: (repo, commitHash, pattern, glob, maxResults) =>
      searchCodeAtCommit(repo, commitHash, pattern, glob, maxResults, redis),
    fetchDiff,
    fetchFileAtCommit: (repo, path, commitHash) =>
      fetchFileAtCommit(repo, path, commitHash, redis),
    getPRDetails,
    createInlineComment,
    createComment,
    listComments,
    assignPR,
    updatePRStatus,
  };
}

export function adaptBitbucketWebhook(
  payload: BBWebhookPayload,
  eventKey: BBEventKey
): WebhookPayload {
  const pr = payload.pullrequest!;
  return {
    platform: "bitbucket",
    prId: pr.id,
    repo: payload.repository.full_name,
    authorAccountId: pr.author.account_id,
    authorName: pr.author.display_name,
    commitHash: pr.source.commit.hash,
    diffHref: pr.links.diff.href,
    eventKey,
  };
}
