import { sql } from "drizzle-orm";

import type { DatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";
import type { QueueContext } from "@/contexts/queue-context";
export interface HealthChecks {
  database: boolean;
  redis: boolean;
  llm: boolean;
  pgvector: boolean;
  pool_ok: boolean;
}

export async function runHealthChecks(
  dbCtx: DatabaseContext,
  queueCtx: QueueContext,
  llmCtx: LLMContext,
  _isDeep: boolean
): Promise<HealthChecks> {
  const shouldRunDeep = true;

  const [dbOk, redisOk, llmOk, vectorOk] = await Promise.all([
    (async () => {
      try {
        await dbCtx.httpDb.execute(sql`SELECT 1`);
        return true;
      } catch {
        return false;
      }
    })(),
    (async () => {
      try {
        await queueCtx.queue.review.getJobCounts();
        return true;
      } catch {
        return false;
      }
    })(),
    shouldRunDeep
      ? (async () => {
          try {
            return await llmCtx.llm.healthCheck();
          } catch {
            return false;
          }
        })()
      : Promise.resolve(true),
    shouldRunDeep
      ? (async () => {
          try {
            const result = await dbCtx.httpDb.execute(
              sql`SELECT 1 FROM pg_extension WHERE extname = 'vector'`
            );
            return result.rows.length > 0;
          } catch {
            return false;
          }
        })()
      : Promise.resolve(true),
  ]);

  return {
    database: dbOk,
    redis: redisOk,
    llm: llmOk,
    pgvector: vectorOk,
    pool_ok: true,
  };
}
