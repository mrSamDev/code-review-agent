-- Add review_warning to runtime_event_type enum
-- ALTER TYPE ... ADD VALUE is safe in PostgreSQL (no table rewrite, no ACCESS EXCLUSIVE lock)
-- The value is added at the end of the enum's sort order, which matches our current usage.
ALTER TYPE "public"."runtime_event_type" ADD VALUE 'review_warning';
