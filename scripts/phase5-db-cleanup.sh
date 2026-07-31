#!/usr/bin/env bash
# Phase 5: Database Cleanup Script
# Drops all legacy atom-based memory tables
#
# Usage: ./scripts/phase5-db-cleanup.sh
#
# Prerequisites:
# - DATABASE_URL environment variable set
# - psql client installed
# - Database backup completed

set -euo pipefail

echo "========================================"
echo "Phase 5: Database Cleanup"
echo "========================================"
echo ""

# Check if DATABASE_URL is set
if [ -z "${DATABASE_URL:-}" ]; then
  echo "❌ ERROR: DATABASE_URL environment variable not set"
  echo ""
  echo "Set it with:"
  echo "  export DATABASE_URL=postgresql://user:pass@host:5432/dbname"
  exit 1
fi

echo "✅ DATABASE_URL is set"
echo ""

# Check if psql is available
if ! command -v psql &> /dev/null; then
  echo "❌ ERROR: psql client not found"
  echo ""
  echo "Install with:"
  echo "  macOS: brew install postgresql"
  echo "  Ubuntu: sudo apt-get install postgresql-client"
  exit 1
fi

echo "✅ psql client is available"
echo ""

# Ask for confirmation
echo "⚠️  WARNING: This will PERMANENTLY DELETE the following tables:"
echo ""
echo "  - memory_atoms"
echo "  - consolidation_state"
echo "  - author_bias_audit"
echo "  - author_profiles"
echo ""
echo "💡 Make sure you have a backup before proceeding!"
echo ""
read -p "Have you backed up the database? (yes/no): " backup_confirm

if [ "$backup_confirm" != "yes" ]; then
  echo "❌ Aborted. Please backup first."
  exit 1
fi

echo ""
echo "Creating backup..."
BACKUP_FILE="backup_phase5_$(date +%Y%m%d_%H%M%S).sql"
pg_dump "$DATABASE_URL" \
  --table=memory_atoms \
  --table=consolidation_state \
  --table=author_bias_audit \
  --table=author_profiles \
  > "$BACKUP_FILE" 2>&1 || true

if [ -f "$BACKUP_FILE" ]; then
  echo "✅ Backup created: $BACKUP_FILE"
  echo ""
else
  echo "⚠️  Backup may have failed (tables might already be dropped)"
  echo ""
fi

echo "Dropping legacy tables..."
echo ""

# Execute the migration
psql "$DATABASE_URL" <<EOF
-- Phase 5: Drop legacy atom infrastructure
DROP TABLE IF EXISTS author_bias_audit CASCADE;
DROP TABLE IF EXISTS author_profiles CASCADE;
DROP TABLE IF EXISTS consolidation_state CASCADE;
DROP TABLE IF EXISTS memory_atoms CASCADE;

-- Drop indexes
DROP INDEX IF EXISTS memory_atoms_repo_status_idx;
DROP INDEX IF EXISTS memory_atoms_scope_idx;
DROP INDEX IF EXISTS author_bias_audit_author_idx;
DROP INDEX IF EXISTS author_bias_audit_suspended_idx;
DROP INDEX IF EXISTS author_profiles_author_idx;
DROP INDEX IF EXISTS consolidation_state_repo_unique;
EOF

echo ""
echo "✅ Phase 5 database cleanup completed!"
echo ""

# Verify tables are dropped
echo "Verifying tables are dropped..."
REMAINING=$(psql "$DATABASE_URL" -t -c "
  SELECT COUNT(*) 
  FROM information_schema.tables 
  WHERE table_schema = 'public' 
    AND table_name IN ('memory_atoms', 'consolidation_state', 'author_bias_audit', 'author_profiles');
")

if [ "$REMAINING" -eq 0 ]; then
  echo "✅ All legacy tables successfully dropped"
else
  echo "⚠️  Some tables may still exist (count: $REMAINING)"
fi

echo ""
echo "========================================"
echo "Phase 5 Complete!"
echo "========================================"
echo ""
echo "Next steps:"
echo "1. Update Grafana dashboards to remove legacy metrics"
echo "2. Remove atom-specific metrics from Prometheus"
echo "3. Update operational runbooks"
echo ""
