-- Phase 5: Drop legacy atom infrastructure
-- Date: 2026-05-21
-- Description: Remove all legacy atom-based memory tables

-- Drop tables in order to respect foreign keys
DROP TABLE IF EXISTS author_bias_audit CASCADE;
DROP TABLE IF EXISTS author_profiles CASCADE;
DROP TABLE IF EXISTS consolidation_state CASCADE;
DROP TABLE IF EXISTS memory_atoms CASCADE;

-- Drop indexes (if any remain after CASCADE)
DROP INDEX IF EXISTS memory_atoms_repo_status_idx;
DROP INDEX IF EXISTS memory_atoms_scope_idx;
DROP INDEX IF EXISTS author_bias_audit_author_idx;
DROP INDEX IF EXISTS author_bias_audit_suspended_idx;
DROP INDEX IF EXISTS author_profiles_author_idx;
DROP INDEX IF EXISTS consolidation_state_repo_unique;

-- Drop enums (if no longer used by other tables)
-- Note: Keeping atom_status enum as it may still be referenced in schema
-- Uncomment if completely unused:
-- DROP TYPE IF EXISTS atom_status CASCADE;

-- Log completion
DO $$
BEGIN
  RAISE NOTICE 'Phase 5 cleanup completed: Legacy atom tables dropped';
END $$;
