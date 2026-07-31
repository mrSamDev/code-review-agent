import { getPool } from "../src/db/client.ts"

async function main() {
  const pool = getPool()

  const atoms = await pool.query(`
    SELECT id, status, category, scope, scope_value, lesson, confidence, support_count, promoted_at
    FROM memory_atoms
    ORDER BY status, confidence DESC
  `)

  console.log("\n=== Atoms ===\n")
  for (const atom of atoms.rows as any[]) {
    console.log(`[${atom.status.toUpperCase()}] ${atom.category}`)
    console.log(`  Scope: ${atom.scope}${atom.scope_value ? ` = ${atom.scope_value}` : ""}`)
    console.log(`  Lesson: ${atom.lesson}`)
    console.log(`  Confidence: ${atom.confidence}% | Support: ${atom.support_count}`)
    if (atom.promoted_at) console.log(`  Promoted: ${atom.promoted_at}`)
    console.log()
  }

  await pool.end()
}

main().catch(console.error)