import { sql } from "drizzle-orm";
import { getConfig } from "@/config";
import { createDb, createPool } from "@/db/client";
import { consolidationState } from "@/memory/schema";
import { createChildLogger } from "@/observability/logger";

const logger = createChildLogger({ component: "consolidation-worker" });

/**
 * Run consolidation for a repo. Stub that updates consolidation_state
 * so the test can verify it runs without throwing.
 */
export async function runConsolidation(repo: string): Promise<void> {
  const cfg = getConfig();
  const pool = createPool(cfg.DATABASE_URL, 1);
  const db = createDb(pool);

  const now = new Date();

  await db
    .insert(consolidationState)
    .values({
      repo,
      lastConsolidatedAt: now,
      nextRunAt: new Date(now.getTime() + 3600_000),
      findingsProcessed: 0,
      atomsGenerated: 0,
    })
    .onConflictDoUpdate({
      target: consolidationState.repo,
      set: {
        lastConsolidatedAt: now,
        nextRunAt: sql`EXCLUDED.next_run_at`,
      },
    });

  await pool.end();

  logger.warn({ repo }, "Consolidation is a no-op: only timestamp updated, no atoms generated");
  logger.info({ repo }, "Consolidation complete");
}
