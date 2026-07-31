import { getPool } from '../src/db/client.ts'

async function main() {
  const pool = getPool()

  // Check embeddings
  const withEmbeddings = await pool.query("SELECT count(*) FROM findings WHERE message_embedding IS NOT NULL")
  console.log('Findings with embeddings:', withEmbeddings.rows)

  const withoutEmbeddings = await pool.query("SELECT count(*) FROM findings WHERE message_embedding IS NULL")
  console.log('Findings without embeddings:', withoutEmbeddings.rows)

  // Check when findings were created
  const oldest = await pool.query("SELECT min(created_at) as oldest, max(created_at) as newest FROM findings")
  console.log('Findings date range:', oldest.rows)

  await pool.end()
}

main().catch(console.error)