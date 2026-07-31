CREATE TYPE "public"."runtime_event_type" AS ENUM('review_queued', 'review_started', 'stage_started', 'stage_completed', 'llm_call', 'memory_retrieved', 'comment_posted', 'review_completed', 'review_failed');--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trace_id" text,
	"review_id" text,
	"chunk_index" integer,
	"model" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"cache_creation_tokens" integer DEFAULT 0,
	"cache_read_tokens" integer DEFAULT 0,
	"latency_ms" integer,
	"success" boolean,
	"error_category" text,
	"prompt_version" text,
	"attempt_number" integer,
	"timestamp" timestamp DEFAULT now() NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb
);
--> statement-breakpoint
CREATE TABLE "review_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trace_id" text,
	"review_id" text,
	"chunk_index" integer,
	"file_path" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"memory_items_used" integer,
	"latency_ms" integer,
	"findings_count" integer,
	"success" boolean,
	"error_category" text,
	"timestamp" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runtime_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trace_id" text,
	"span_id" text,
	"parent_span_id" text,
	"review_id" text,
	"event_type" "runtime_event_type" NOT NULL,
	"stage" text,
	"timestamp" timestamp DEFAULT now() NOT NULL,
	"duration_ms" integer,
	"error_category" text,
	"attempt_number" integer,
	"worker_id" text,
	"metadata" jsonb DEFAULT '{}'::jsonb
);
--> statement-breakpoint
ALTER TABLE "review_jobs" ADD COLUMN "trace_id" text;--> statement-breakpoint
ALTER TABLE "review_jobs" ADD COLUMN "worker_id" text;--> statement-breakpoint
CREATE INDEX "llm_calls_trace_idx" ON "llm_calls" USING btree ("trace_id");--> statement-breakpoint
CREATE INDEX "llm_calls_timestamp_idx" ON "llm_calls" USING btree ("timestamp");--> statement-breakpoint
CREATE INDEX "llm_calls_model_idx" ON "llm_calls" USING btree ("model");--> statement-breakpoint
CREATE INDEX "review_chunks_trace_idx" ON "review_chunks" USING btree ("trace_id");--> statement-breakpoint
CREATE INDEX "review_chunks_timestamp_idx" ON "review_chunks" USING btree ("timestamp");--> statement-breakpoint
CREATE INDEX "runtime_events_trace_idx" ON "runtime_events" USING btree ("trace_id");--> statement-breakpoint
CREATE INDEX "runtime_events_event_type_idx" ON "runtime_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "runtime_events_timestamp_idx" ON "runtime_events" USING btree ("timestamp");--> statement-breakpoint
CREATE INDEX "runtime_events_stage_idx" ON "runtime_events" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "review_jobs_trace_idx" ON "review_jobs" USING btree ("trace_id");