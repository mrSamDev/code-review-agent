CREATE TYPE "public"."atom_status" AS ENUM('shadow', 'active', 'retired');--> statement-breakpoint
CREATE TYPE "public"."finding_outcome_status" AS ENUM('pending', 'resolved', 'dismissed', 'stale', 'replied', 'inconclusive');--> statement-breakpoint
CREATE TYPE "public"."review_job_status" AS ENUM('queued', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."rule_type" AS ENUM('ignore', 'emphasize', 'style', 'scope');--> statement-breakpoint
CREATE TABLE "api_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"token_hash" text NOT NULL,
	"scope" text NOT NULL,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_used_at" timestamp,
	CONSTRAINT "api_tokens_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "author_bias_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" uuid NOT NULL,
	"category" text NOT NULL,
	"baseline_dismiss_rate" integer NOT NULL,
	"author_dismiss_rate" integer NOT NULL,
	"deviation" integer NOT NULL,
	"is_suspended" boolean DEFAULT false,
	"suspended_at" timestamp,
	"alert_logged" boolean DEFAULT false,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "author_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" uuid NOT NULL,
	"preferences" jsonb,
	"recurring_patterns" jsonb,
	"strengths" jsonb,
	"feedback_signature" jsonb,
	"sample_size" integer DEFAULT 0,
	"supporting_finding_ids" jsonb,
	"forbidden_vocab_violations" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "authors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bitbucket_username" text NOT NULL,
	"display_name" text,
	"is_bot" boolean DEFAULT false,
	"first_seen_at" timestamp DEFAULT now() NOT NULL,
	"last_active_at" timestamp DEFAULT now() NOT NULL,
	"total_prs" integer DEFAULT 1,
	"profiling_disabled" boolean DEFAULT false,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "authors_username_unique" UNIQUE("bitbucket_username")
);
--> statement-breakpoint
CREATE TABLE "consolidation_state" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo" text NOT NULL,
	"last_consolidated_at" timestamp,
	"findings_processed" integer DEFAULT 0,
	"atoms_generated" integer DEFAULT 0,
	"next_run_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "consolidation_state_repo_unique" UNIQUE("repo")
);
--> statement-breakpoint
CREATE TABLE "embedding_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_hash" text NOT NULL,
	"model" text NOT NULL,
	"embedding" vector(768) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_accessed_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "embedding_cache_unique" UNIQUE("content_hash","model")
);
--> statement-breakpoint
CREATE TABLE "finding_outcomes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"finding_id" uuid NOT NULL,
	"status" "finding_outcome_status",
	"resolved_at" timestamp,
	"resolver_user" text,
	"reply_count" integer DEFAULT 0,
	"poll_count" integer DEFAULT 0,
	"last_polled_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo" text NOT NULL,
	"pr_id" text NOT NULL,
	"commit_sha" text NOT NULL,
	"file_path" text NOT NULL,
	"line_range_start" integer,
	"line_range_end" integer,
	"category" text NOT NULL,
	"severity" text NOT NULL,
	"message" text NOT NULL,
	"message_hash" text NOT NULL,
	"message_embedding" vector(768),
	"bitbucket_comment_id" text,
	"author_id" uuid,
	"embedding_model" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "findings_unique" UNIQUE("repo","pr_id","commit_sha","file_path","line_range_start","line_range_end","message")
);
--> statement-breakpoint
CREATE TABLE "memory_atoms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo" text NOT NULL,
	"scope" text NOT NULL,
	"scope_value" text,
	"category" text,
	"lesson" text NOT NULL,
	"lesson_embedding" vector(768),
	"status" "atom_status" DEFAULT 'shadow' NOT NULL,
	"confidence" integer DEFAULT 50,
	"support_count" integer DEFAULT 0,
	"use_count" integer DEFAULT 0,
	"last_used_at" timestamp,
	"source_finding_ids" jsonb,
	"version" integer DEFAULT 1,
	"promoted_at" timestamp,
	"retired_at" timestamp,
	"retirement_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repo_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo" text NOT NULL,
	"rule_type" "rule_type" NOT NULL,
	"payload" jsonb NOT NULL,
	"payload_hash" text NOT NULL,
	"glob" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"deactivated_at" timestamp,
	"deactivated_by" text,
	CONSTRAINT "repo_rules_unique" UNIQUE("repo","rule_type","payload_hash")
);
--> statement-breakpoint
CREATE TABLE "retrieval_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pr_id" text NOT NULL,
	"repo" text NOT NULL,
	"active_atom_ids" jsonb DEFAULT '[]'::jsonb,
	"shadow_atom_ids" jsonb DEFAULT '[]'::jsonb,
	"rejected_items" jsonb DEFAULT '[]'::jsonb,
	"context_token_count" integer,
	"reviewed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo" text NOT NULL,
	"pr_id" text NOT NULL,
	"commit_sha" text NOT NULL,
	"status" "review_job_status" DEFAULT 'queued' NOT NULL,
	"memory_enabled" boolean DEFAULT true,
	"findings_count" integer DEFAULT 0,
	"error_message" text,
	"started_at" timestamp,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "review_jobs_repo_pr_unique" UNIQUE("repo","pr_id")
);
--> statement-breakpoint
ALTER TABLE "author_bias_audit" ADD CONSTRAINT "author_bias_audit_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "author_profiles" ADD CONSTRAINT "author_profiles_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_outcomes" ADD CONSTRAINT "finding_outcomes_finding_id_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_tokens_username_idx" ON "api_tokens" USING btree ("username");--> statement-breakpoint
CREATE INDEX "author_bias_audit_author_idx" ON "author_bias_audit" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "author_bias_audit_suspended_idx" ON "author_bias_audit" USING btree ("is_suspended");--> statement-breakpoint
CREATE INDEX "author_profiles_author_idx" ON "author_profiles" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "authors_bot_idx" ON "authors" USING btree ("is_bot");--> statement-breakpoint
CREATE INDEX "embedding_cache_hash_idx" ON "embedding_cache" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "finding_outcomes_finding_idx" ON "finding_outcomes" USING btree ("finding_id");--> statement-breakpoint
CREATE INDEX "finding_outcomes_status_idx" ON "finding_outcomes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "findings_repo_idx" ON "findings" USING btree ("repo");--> statement-breakpoint
CREATE INDEX "findings_pr_idx" ON "findings" USING btree ("repo","pr_id");--> statement-breakpoint
CREATE INDEX "findings_author_idx" ON "findings" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "memory_atoms_repo_status_idx" ON "memory_atoms" USING btree ("repo","status");--> statement-breakpoint
CREATE INDEX "memory_atoms_scope_idx" ON "memory_atoms" USING btree ("repo","scope","scope_value");--> statement-breakpoint
CREATE INDEX "repo_rules_repo_active_idx" ON "repo_rules" USING btree ("repo","active");--> statement-breakpoint
CREATE INDEX "review_jobs_repo_pr_idx" ON "review_jobs" USING btree ("repo","pr_id");--> statement-breakpoint
CREATE INDEX "review_jobs_status_idx" ON "review_jobs" USING btree ("status");