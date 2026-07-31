ALTER TABLE "api_tokens" ADD COLUMN "token_id" text;--> statement-breakpoint
CREATE INDEX "llm_calls_review_chunk_idx" ON "llm_calls" USING btree ("review_id","chunk_index");--> statement-breakpoint
CREATE INDEX "review_chunks_review_chunk_idx" ON "review_chunks" USING btree ("review_id","chunk_index");--> statement-breakpoint
CREATE INDEX "runtime_events_review_idx" ON "runtime_events" USING btree ("review_id","timestamp");--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_token_id_unique" UNIQUE("token_id");