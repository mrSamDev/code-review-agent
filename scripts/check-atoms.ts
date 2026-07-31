import { getPool } from '../src/db/client.ts'

const pool = getPool()

const total = await pool.query('select count(*) from memory_atoms')
console.log('Total atoms:', total.rows)

const byStatus = await pool.query("select status, count(*) from memory_atoms group by status")
console.log('By status:', byStatus.rows)

await pool.end()