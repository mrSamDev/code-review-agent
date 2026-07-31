-- Add agent_tool_used to runtime_event_type enum
-- ALTER TYPE ... ADD VALUE is safe in PostgreSQL (no table rewrite, no ACCESS EXCLUSIVE lock)
ALTER TYPE "public"."runtime_event_type" ADD VALUE 'agent_tool_used';
