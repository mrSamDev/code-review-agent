CREATE TYPE "public"."finding_status" AS ENUM('pending', 'posted', 'failed');--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "status" "finding_status" DEFAULT 'pending' NOT NULL;