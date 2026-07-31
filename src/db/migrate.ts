import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as drizzleMigrate } from "drizzle-orm/node-postgres/migrator";
import { loadConfig } from "@/config";
import { createMigrationPool } from "@/db/client";
import { createChildLogger } from "@/observability/logger";

const logger = createChildLogger({ component: "migrate" });

export async function migrate(): Promise<void> {
  const cfg = loadConfig();
  const pool = createMigrationPool(cfg);

  try {
    await pool.query("CREATE EXTENSION IF NOT EXISTS vector;");
    logger.info("pgvector extension enabled");

    const db = drizzle(pool);
    await drizzleMigrate(db, { migrationsFolder: "./drizzle" });
    logger.info("Migrations completed successfully");

    // Add 'ignored' to finding_outcome_status enum if not present
    await pool
      .query(`
      ALTER TYPE finding_outcome_status ADD VALUE 'ignored';
    `)
      .catch((err: Error) => {
        // 42710 = duplicate_object — value already exists, safe to ignore
        if ("code" in err && (err as Record<string, unknown>).code === "42710") {
          logger.info("'ignored' already exists in finding_outcome_status enum");
        } else {
          logger.warn({ err: err.message }, "Failed to add 'ignored' to enum");
        }
      });
    logger.info("'ignored' added to finding_outcome_status enum");

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_findings_embedding_hnsw
        ON findings
        USING hnsw (message_embedding vector_cosine_ops)
        WITH (m = 16, ef_construction = 200);
    `);
    logger.info("HNSW index on findings.message_embedding created");
  } catch (err) {
    logger.error({ err: (err as Error).message }, "Migration failed");
    throw err;
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  try {
    await migrate();
    process.exit(0);
  } catch {
    process.exit(1);
  }
}
