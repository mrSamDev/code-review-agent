import * as comments from "@/api/github/endpoints/comments";
import * as api from "@/api/github/endpoints/pull-requests";
import type { PlatformClient, WebhookPayload } from "@/platform/types";
import type { GHWebhookPayload } from "@/webhooks/types";

export function createGitHubPlatform(): PlatformClient {
  return {
    searchCodeAtCommit: api.searchCodeAtCommit,
    fetchDiff: (diffHref: string) => {
      // diffHref expected as "owner/repo/prId"
      const [owner, repo, prIdStr] = diffHref.split("/");
      return api.fetchDiff(`${owner}/${repo}`, Number(prIdStr));
    },
    fetchFileAtCommit: api.fetchFileAtCommit,
    getPRDetails: api.getPRDetails,
    createInlineComment: comments.createInlineComment,
    createComment: comments.createComment,
    listComments: comments.listReviewComments,
    assignPR: api.assignPR,
    updatePRStatus: api.updatePRStatus,
  };
}

export function adaptGitHubWebhook(payload: GHWebhookPayload, eventKey: string): WebhookPayload {
  const pr = payload.pull_request!;
  return {
    platform: "github",
    prId: pr.number,
    repo: payload.repository.full_name,
    authorAccountId: String(pr.user.id),
    authorName: pr.user.login,
    commitHash: pr.head.sha,
    diffHref: `${payload.repository.full_name}/${pr.number}`,
    eventKey,
  };
}
