ALTER TABLE "finding_outcomes" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "memory_strategy" text;--> statement-breakpoint
ALTER TABLE "retrieval_log" ADD COLUMN "retrieval_version" text;