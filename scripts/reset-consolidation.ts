import { getPool } from "../src/db/client.ts"

async function main() {
  const pool = getPool()

  // Reset last_consolidated_at to before all findings so all are processed
  await pool.query(`
    UPDATE consolidation_state
    SET last_consolidated_at = '2026-05-15 00:00:00'
    WHERE repo = 'mrsam-dev/bitbucket-webhook'
  `)

  console.log("Reset consolidation state")
  await pool.end()
}

main().catch(console.error)