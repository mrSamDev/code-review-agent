-- Restore tables dropped by 0005 that remain referenced in schema.ts
CREATE TABLE IF NOT EXISTS author_profiles (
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
ALTER TABLE "author_profiles" DROP CONSTRAINT IF EXISTS "author_profiles_author_id_authors_id_fk";
--> statement-breakpoint
ALTER TABLE "author_profiles" ADD CONSTRAINT "author_profiles_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "author_profiles_author_idx" ON "author_profiles" USING btree ("author_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS author_bias_audit (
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
ALTER TABLE "author_bias_audit" DROP CONSTRAINT IF EXISTS "author_bias_audit_author_id_authors_id_fk";
--> statement-breakpoint
ALTER TABLE "author_bias_audit" ADD CONSTRAINT "author_bias_audit_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "author_bias_audit_author_idx" ON "author_bias_audit" USING btree ("author_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "author_bias_audit_suspended_idx" ON "author_bias_audit" USING btree ("is_suspended");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS consolidation_state (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "repo" text NOT NULL,
  "last_consolidated_at" timestamp,
  "findings_processed" integer DEFAULT 0,
  "atoms_generated" integer DEFAULT 0,
  "next_run_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "consolidation_state_repo_unique" UNIQUE ("repo")
);
