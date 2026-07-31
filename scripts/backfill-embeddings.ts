#!/usr/bin/env node
import { getPool } from "../src/db/client.ts"
import { embedBatch } from "../src/memory/semantic/embeddings.ts"

function toPgVector(embedding: number[]): string {
  return `[${embedding.join(",")}]`
}

async function main() {
  const pool = getPool()
  const BATCH_SIZE = 20

  const findings = await pool.query(`
    SELECT id, message
    FROM findings
    WHERE message_embedding IS NULL
    ORDER BY created_at ASC
  `)

  const total = findings.rows.length
  console.log(`Found ${total} findings without embeddings`)

  if (total === 0) {
    console.log("Nothing to do")
    await pool.end()
    return
  }

  let processed = 0
  let failed = 0

  for (let i = 0; i < findings.rows.length; i += BATCH_SIZE) {
    const batch = findings.rows.slice(i, i + BATCH_SIZE)
    const messages = batch.map((f) => f.message)

    console.log(`Processing ${i + 1}-${Math.min(i + BATCH_SIZE, total)} of ${total}...`)

    try {
      const embeddings = await embedBatch(messages)

      for (let j = 0; j < batch.length; j++) {
        const finding = batch[j]
        const embedding = embeddings[j]

        if (embedding && embedding.length > 0) {
          const pgVector = toPgVector(embedding)
          await pool.query(
            `UPDATE findings SET message_embedding = $1::vector(768) WHERE id = $2`,
            [pgVector, finding.id]
          )
          processed++
        } else {
          failed++
          console.warn(`No embedding for finding ${finding.id}`)
        }
      }
    } catch (err) {
      console.error(`Batch failed:`, err)
      failed += batch.length
    }
  }

  console.log(`\nDone. Processed: ${processed}, Failed: ${failed}`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})