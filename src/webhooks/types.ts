import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { DatabaseContext } from "@/contexts/database-context";
import type { ObservabilityContext } from "@/contexts/observability-context";
import type { QueueContext } from "@/contexts/queue-context";

const BBAuthorSchema = z.object({
  account_id: z.string(),
  display_name: z.string(),
  uuid: z.string(),
});

const BBCommitSchema = z.object({
  hash: z.string(),
});

const BBBranchSchema = z.object({
  name: z.string(),
});

const BBRepoSchema = z.object({
  full_name: z.string(), // "workspace/repo-slug"
  name: z.string(),
  uuid: z.string(),
});

export const BBPullRequestSchema = z.object({
  id: z.number(),
  title: z.string(),
  state: z.enum(["OPEN", "MERGED", "DECLINED", "SUPERSEDED"]),
  author: BBAuthorSchema,
  source: z.object({
    commit: BBCommitSchema,
    branch: BBBranchSchema,
  }),
  destination: z.object({
    branch: BBBranchSchema,
  }),
  links: z.object({
    diff: z.object({ href: z.string() }),
    self: z.object({ href: z.string() }),
  }),
});


export const BBCommentSchema = z.object({
  id: z.number().nullable(),
  content: z
    .object({
      raw: z.string().optional(),
      markup: z.string().optional(),
      html: z.string().optional(),
    })
    .optional(),
  created_on: z.string().optional(),
  updated_on: z.string().optional(),
  deleted: z.boolean().optional(),
  resolved: z.boolean().optional(),
  parent: z
    .object({
      id: z.number().nullable(),
    })
    .optional(),
  user: BBAuthorSchema.optional(),
  inline: z
    .object({
      path: z.string().optional(),
      from: z.number().optional(),
      to: z.number().optional(),
    })
    .optional(),
  replies: z.array(z.unknown()).optional(),
});

export const BBCommentEventSchema = z.object({
  pullrequest: BBPullRequestSchema,
  repository: BBRepoSchema,
  actor: BBAuthorSchema,
  comment: BBCommentSchema.nullish(),
});


export const BBWebhookPayloadSchema = z.object({
  pullrequest: BBPullRequestSchema.optional(),
  repository: BBRepoSchema,
  actor: BBAuthorSchema,
  comment: BBCommentSchema.nullish(),
});

export type BBWebhookPayload = z.infer<typeof BBWebhookPayloadSchema>;


export const GHUserSchema = z.object({
  login: z.string(),
  id: z.number(),
  type: z.string(),
});

export const GHRepoSchema = z.object({
  full_name: z.string(), // "owner/repo"
  name: z.string(),
  owner: z.object({ login: z.string() }),
});

export const GHBranchSchema = z.object({
  ref: z.string(),
  sha: z.string(),
});

export const GHPullRequestSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  draft: z.boolean().default(false),
  user: GHUserSchema,
  head: GHBranchSchema,
  base: GHBranchSchema,
  body: z.string().nullable().optional(),
  diff_url: z.string().optional(),
});

export const GHWebhookPayloadSchema = z.object({
  action: z.string().optional(),
  number: z.number().optional(),
  pull_request: GHPullRequestSchema.optional(),
  repository: GHRepoSchema,
  sender: GHUserSchema,
  comment: z
    .object({
      id: z.number(),
      body: z.string(),
      user: GHUserSchema,
      path: z.string().optional(),
      line: z.number().optional(),
      commit_id: z.string().optional(),
    })
    .optional(),
});

export type GHWebhookPayload = z.infer<typeof GHWebhookPayloadSchema>;

export type GHEventKey = (typeof GH_HANDLED_EVENTS)[number];

export const GH_HANDLED_EVENTS = [
  "pull_request.opened",
  "pull_request.synchronize",
  "pull_request.reopened",
  "pull_request.ready_for_review",
  "pull_request_review_comment.created",
  "pull_request_review_comment.deleted",
  "issue_comment.created",
] as const;

export const HANDLED_EVENTS = [
  "pullrequest:created",
  "pullrequest:updated",
  "pullrequest:comment_created",
  "pullrequest:comment_resolved",
  "pullrequest:comment_deleted",
  "pullrequest:comment_updated",
] as const;

export type BBEventKey = (typeof HANDLED_EVENTS)[number];

export const OUTCOME_EVENTS: BBEventKey[] = [
  "pullrequest:comment_created",
  "pullrequest:comment_resolved",
  "pullrequest:comment_deleted",
] as const;

export type WebhookRouteRegistrar = (
  app: FastifyInstance,
  dbCtx: DatabaseContext,
  queueCtx: QueueContext,
  observabilityCtx: ObservabilityContext
) => Promise<void>;
