import { getPool } from '../src/db/client.ts'

async function main() {
  const pool = getPool()

  const total = await pool.query('select count(*) from findings')
  console.log('Total findings:', total.rows)

  const byStatus = await pool.query("select status, count(*) from finding_outcomes group by status")
  console.log('By outcome status:', byStatus.rows)

  const byCategory = await pool.query("select category, count(*) from findings group by category order by count desc limit 10")
  console.log('By category:', byCategory.rows)

  const byRepo = await pool.query("select repo, count(*) from findings group by repo")
  console.log('By repo:', byRepo.rows)

  await pool.end()
}

main().catch(console.error)