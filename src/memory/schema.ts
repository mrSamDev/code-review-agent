// Database schema definitions for the memory system.

import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  vector,
} from "drizzle-orm/pg-core";


export const authors = pgTable(
  "authors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bitbucketUsername: text("bitbucket_username").notNull(),
    displayName: text("display_name"),
    isBot: boolean("is_bot").default(false),
    firstSeenAt: timestamp("first_seen_at").defaultNow().notNull(),
    lastActiveAt: timestamp("last_active_at").defaultNow().notNull(),
    totalPrs: integer("total_prs").default(1),
    profilingDisabled: boolean("profiling_disabled").default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    unique("authors_username_unique").on(t.bitbucketUsername),
    index("authors_bot_idx").on(t.isBot),
  ]
);

export const authorProfiles = pgTable(
  "author_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    preferences: jsonb("preferences").$type<Record<string, unknown>>(),
    recurringPatterns: jsonb("recurring_patterns").$type<Record<string, unknown>>(),
    strengths: jsonb("strengths").$type<Record<string, unknown>>(),
    feedbackSignature: jsonb("feedback_signature").$type<Record<string, unknown>>(),
    sampleSize: integer("sample_size").default(0),
    supportingFindingIds: jsonb("supporting_finding_ids").$type<string[]>(),
    forbiddenVocabViolations: jsonb("forbidden_vocab_violations").$type<string[]>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("author_profiles_author_idx").on(t.authorId)]
);

export const authorBiasAudit = pgTable(
  "author_bias_audit",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    baselineDismissRate: integer("baseline_dismiss_rate").notNull(),
    authorDismissRate: integer("author_dismiss_rate").notNull(),
    deviation: integer("deviation").notNull(),
    isSuspended: boolean("is_suspended").default(false),
    suspendedAt: timestamp("suspended_at"),
    alertLogged: boolean("alert_logged").default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("author_bias_audit_author_idx").on(t.authorId),
    index("author_bias_audit_suspended_idx").on(t.isSuspended),
  ]
);


export const runtimeEventType = pgEnum("runtime_event_type", [
  "review_queued",
  "review_started",
  "stage_started",
  "stage_completed",
  "llm_call",
  "agent_tool_used",
  "memory_retrieved",
  "comment_posted",
  "review_completed",
  "review_failed",
  "review_warning",
]);

export const runtimeEvents = pgTable(
  "runtime_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    traceId: text("trace_id"),
    spanId: text("span_id"),
    parentSpanId: text("parent_span_id"),
    reviewId: text("review_id"),
    eventType: runtimeEventType("event_type").notNull(),
    stage: text("stage"),
    timestamp: timestamp("timestamp").defaultNow().notNull(),
    durationMs: integer("duration_ms"),
    errorCategory: text("error_category"),
    attemptNumber: integer("attempt_number"),
    workerId: text("worker_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
  },
  (t) => [
    index("runtime_events_trace_idx").on(t.traceId),
    index("runtime_events_event_type_idx").on(t.eventType),
    index("runtime_events_timestamp_idx").on(t.timestamp),
    index("runtime_events_stage_idx").on(t.stage),
    index("runtime_events_review_idx").on(t.reviewId, t.timestamp),
  ]
);

export const llmCalls = pgTable(
  "llm_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    traceId: text("trace_id"),
    reviewId: text("review_id"),
    chunkIndex: integer("chunk_index"),
    model: text("model"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheCreationTokens: integer("cache_creation_tokens").default(0),
    cacheReadTokens: integer("cache_read_tokens").default(0),
    latencyMs: integer("latency_ms"),
    success: boolean("success"),
    errorCategory: text("error_category"),
    promptVersion: text("prompt_version"),
    attemptNumber: integer("attempt_number"),
    timestamp: timestamp("timestamp").defaultNow().notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
  },
  (t) => [
    index("llm_calls_trace_idx").on(t.traceId),
    index("llm_calls_timestamp_idx").on(t.timestamp),
    index("llm_calls_model_idx").on(t.model),
    index("llm_calls_review_chunk_idx").on(t.reviewId, t.chunkIndex),
  ]
);

export const reviewChunks = pgTable(
  "review_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    traceId: text("trace_id"),
    reviewId: text("review_id"),
    chunkIndex: integer("chunk_index"),
    filePath: text("file_path"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    memoryItemsUsed: integer("memory_items_used"),
    latencyMs: integer("latency_ms"),
    findingsCount: integer("findings_count"),
    success: boolean("success"),
    errorCategory: text("error_category"),
    timestamp: timestamp("timestamp").defaultNow().notNull(),
  },
  (t) => [
    index("review_chunks_trace_idx").on(t.traceId),
    index("review_chunks_timestamp_idx").on(t.timestamp),
    index("review_chunks_review_chunk_idx").on(t.reviewId, t.chunkIndex),
  ]
);


export const findingOutcomeStatus = pgEnum("finding_outcome_status", [
  "pending",
  "resolved",
  "dismissed",
  "stale",
  "replied",
  "inconclusive",
  "ignored",
]);

export const findingStatus = pgEnum("finding_status", ["pending", "posted", "failed"]);

export const findings = pgTable(
  "findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    repo: text("repo").notNull(),
    prId: text("pr_id").notNull(),
    commitSha: text("commit_sha").notNull(),
    filePath: text("file_path").notNull(),
    lineRangeStart: integer("line_range_start"),
    lineRangeEnd: integer("line_range_end"),
    category: text("category").notNull(),
    severity: text("severity").notNull(),
    message: text("message").notNull(),
    messageHash: text("message_hash").notNull(),
    messageEmbedding: vector("message_embedding", { dimensions: 768 }),
    bitbucketCommentId: text("bitbucket_comment_id"),
    authorId: text("author_id"),
    memoryStrategy: text("memory_strategy"),
    embeddingModel: text("embedding_model"),
    status: findingStatus("status").default("pending").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    unique("findings_unique").on(
      t.repo,
      t.prId,
      t.commitSha,
      t.filePath,
      t.lineRangeStart,
      t.lineRangeEnd,
      t.message
    ),
    index("findings_repo_idx").on(t.repo),
    index("findings_pr_idx").on(t.repo, t.prId),
    index("findings_author_idx").on(t.authorId),
  ]
);

export const findingOutcomes = pgTable(
  "finding_outcomes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    findingId: uuid("finding_id")
      .notNull()
      .references(() => findings.id, { onDelete: "cascade" }),
    status: findingOutcomeStatus("status"),
    resolvedAt: timestamp("resolved_at"),
    reason: text("reason"),
    resolverUser: text("resolver_user"),
    replyCount: integer("reply_count").default(0),
    pollCount: integer("poll_count").default(0),
    lastPolledAt: timestamp("last_polled_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("finding_outcomes_finding_idx").on(t.findingId),
    index("finding_outcomes_status_idx").on(t.status),
  ]
);


export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    username: text("username").notNull(),
    tokenHash: text("token_hash").notNull(),
    tokenId: text("token_id"),
    scope: text("scope").notNull(),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at"),
  },
  (t) => [
    unique("api_tokens_hash_unique").on(t.tokenHash),
    unique("api_tokens_token_id_unique").on(t.tokenId),
    index("api_tokens_username_idx").on(t.username),
  ]
);

export const embeddingCache = pgTable(
  "embedding_cache",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contentHash: text("content_hash").notNull(),
    model: text("model").notNull(),
    embedding: vector("embedding", { dimensions: 768 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    lastAccessedAt: timestamp("last_accessed_at").defaultNow().notNull(),
  },
  (t) => [
    unique("embedding_cache_unique").on(t.contentHash, t.model),
    index("embedding_cache_hash_idx").on(t.contentHash),
  ]
);

export const consolidationState = pgTable(
  "consolidation_state",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    repo: text("repo").notNull(),
    lastConsolidatedAt: timestamp("last_consolidated_at"),
    findingsProcessed: integer("findings_processed").default(0),
    atomsGenerated: integer("atoms_generated").default(0),
    nextRunAt: timestamp("next_run_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [unique("consolidation_state_repo_unique").on(t.repo)]
);


export const atomStatus = pgEnum("atom_status", ["shadow", "active", "retired"]);

export const ruleType = pgEnum("rule_type", ["ignore", "emphasize", "style", "scope"]);

export const memoryAtoms = pgTable(
  "memory_atoms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    repo: text("repo").notNull(),
    scope: text("scope").notNull(),
    scopeValue: text("scope_value"),
    category: text("category"),
    lesson: text("lesson").notNull(),
    lessonEmbedding: vector("lesson_embedding", { dimensions: 768 }),
    status: atomStatus("status").default("shadow").notNull(),
    confidence: integer("confidence").default(50),
    supportCount: integer("support_count").default(0),
    useCount: integer("use_count").default(0),
    lastUsedAt: timestamp("last_used_at"),
    sourceFindingIds: jsonb("source_finding_ids").$type<string[]>(),
    version: integer("version").default(1),
    promotedAt: timestamp("promoted_at"),
    retiredAt: timestamp("retired_at"),
    retirementReason: text("retirement_reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("memory_atoms_repo_status_idx").on(t.repo, t.status),
    index("memory_atoms_scope_idx").on(t.repo, t.scope, t.scopeValue),
  ]
);

export const retrievalLog = pgTable("retrieval_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  prId: text("pr_id").notNull(),
  repo: text("repo").notNull(),
  activeAtomIds: jsonb("active_atom_ids").$type<string[]>().default([]),
  shadowAtomIds: jsonb("shadow_atom_ids").$type<string[]>().default([]),
  rejectedItems: jsonb("rejected_items").$type<string[]>().default([]),
  contextTokenCount: integer("context_token_count"),
  retrievalVersion: text("retrieval_version"),
  reviewedAt: timestamp("reviewed_at").defaultNow().notNull(),
});

export const repoRules = pgTable(
  "repo_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    repo: text("repo").notNull(),
    ruleType: ruleType("rule_type").notNull(),
    payload: jsonb("payload").notNull(),
    payloadHash: text("payload_hash").notNull(),
    glob: text("glob"),
    active: boolean("active").default(true).notNull(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    deactivatedAt: timestamp("deactivated_at"),
    deactivatedBy: text("deactivated_by"),
  },
  (t) => [
    index("repo_rules_repo_active_idx").on(t.repo, t.active),
    unique("repo_rules_unique").on(t.repo, t.ruleType, t.payloadHash),
  ]
);


export const reviewJobStatus = pgEnum("review_job_status", ["queued", "running", "done", "failed"]);

export const reviewJobs = pgTable(
  "review_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    repo: text("repo").notNull(),
    prId: text("pr_id").notNull(),
    commitSha: text("commit_sha").notNull(),
    status: reviewJobStatus("status").default("queued").notNull(),
    memoryEnabled: boolean("memory_enabled").default(true),
    findingsCount: integer("findings_count").default(0),
    errorMessage: text("error_message"),
    traceId: text("trace_id"),
    workerId: text("worker_id"),
    startedAt: timestamp("started_at"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    unique("review_jobs_repo_pr_commit_unique").on(t.repo, t.prId, t.commitSha),
    index("review_jobs_repo_pr_idx").on(t.repo, t.prId),
    index("review_jobs_status_idx").on(t.status),
    index("review_jobs_trace_idx").on(t.traceId),
  ]
);
