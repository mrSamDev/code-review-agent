import { z } from "zod";

export const ErrorCategory = {
  LLM_TIMEOUT: "llm_timeout",
  LLM_SCHEMA_ERROR: "llm_schema_error",
  LLM_RATE_LIMIT: "llm_rate_limit",
  PLATFORM_RATE_LIMIT: "platform_rate_limit",
  PLATFORM_AUTH_ERROR: "platform_auth_error",
  DB_CONNECTION_ERROR: "db_connection_error",
  EMBEDDING_FAILURE: "embedding_failure",
  OOM: "oom",
  UNKNOWN: "unknown",
} as const;

export type ErrorCategory = (typeof ErrorCategory)[keyof typeof ErrorCategory];

export type EventType =
  | "review_queued"
  | "review_started"
  | "stage_started"
  | "stage_completed"
  | "llm_call"
  | "agent_tool_used"
  | "memory_retrieved"
  | "comment_posted"
  | "review_completed"
  | "review_failed"
  | "review_warning";

export interface BaseEvent {
  traceId?: string;
  reviewId?: string;
  attemptNumber?: number;
  timestamp: string | Date;
  spanId?: string | null;
  parentSpanId?: string | null;
  stage?: string;
  durationMs?: number;
  errorCategory?: string | null;
  workerId?: string;
}

// Metadata is for diagnostics, not analytics. If it's important
// enough to query, make it a column instead.
const reviewQueuedMeta = z
  .object({
    repo: z.string(),
    prId: z.string(),
    commitSha: z.string(),
  })
  .strict();

const reviewStartedMeta = z
  .object({
    repo: z.string(),
    prId: z.string(),
  })
  .strict();

const stageStartedMeta = z
  .object({
    stage: z.string(),
  })
  .strict();

const stageCompletedMeta = z
  .object({
    stage: z.string(),
    durationMs: z.number(),
    errorCategory: z.string().nullable(),
  })
  .strict();

const llmCallMeta = z
  .object({
    chunkIndex: z.number(),
    model: z.string(),
    inputTokens: z.number(),
    outputTokens: z.number(),
    latencyMs: z.number(),
    success: z.boolean(),
    errorCategory: z.string().nullable(),
  })
  .strict();

const agentToolUsedMeta = z
  .object({
    toolName: z.string(),
    callId: z.string(),
    resultBytes: z.number(),
    resultTokens: z.number(),
    wasReferenced: z.boolean(),
    latencyMs: z.number(),
  })
  .strict();

const memoryRetrievedMeta = z
  .object({
    atomCount: z.number(),
    tokenCount: z.number(),
    retrievalLatencyMs: z.number(),
  })
  .strict();

const commentPostedMeta = z
  .object({
    commentIds: z.array(z.string()),
    findingsCount: z.number(),
  })
  .strict();

const reviewCompletedMeta = z
  .object({
    findingsCount: z.number(),
    durationMs: z.number(),
  })
  .strict();

const reviewFailedMeta = z
  .object({
    errorCategory: z.string(),
    durationMs: z.number(),
  })
  .strict();

const reviewWarningMeta = z
  .object({
    stage: z.string(),
    reason: z.string(),
  })
  .strict();

export const metadataSchemas: Record<EventType, z.ZodSchema> = {
  review_queued: reviewQueuedMeta,
  review_started: reviewStartedMeta,
  stage_started: stageStartedMeta,
  stage_completed: stageCompletedMeta,
  llm_call: llmCallMeta,
  agent_tool_used: agentToolUsedMeta,
  memory_retrieved: memoryRetrievedMeta,
  comment_posted: commentPostedMeta,
  review_completed: reviewCompletedMeta,
  review_failed: reviewFailedMeta,
  review_warning: reviewWarningMeta,
};

export type RuntimeEvent = BaseEvent & {
  eventType: EventType;
  metadata: Record<string, unknown>;
};

export interface EmitEventInput {
  type: EventType;
  stage?: string;
  durationMs?: number;
  errorCategory?: ErrorCategory | string | null;
  metadata?: Record<string, unknown>;
}
