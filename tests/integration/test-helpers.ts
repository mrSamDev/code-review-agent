import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as drizzleMigrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { GenericContainer, type StartedTestContainer, Wait } from "testcontainers";
import * as schema from "../../src/memory/schema.ts";

let pgContainer: StartedTestContainer | null = null;
let redisContainer: StartedTestContainer | null = null;
let pgPool: Pool | null = null;

export async function startTestContainers(): Promise<void> {
  if (pgContainer && pgPool) {
    return; // Already started
  }

  try {
    pgContainer = await new GenericContainer("pgvector/pgvector:pg16")
      .withEnvironment({
        POSTGRES_USER: "test",
        POSTGRES_PASSWORD: "test",
        POSTGRES_DB: "test",
      })
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage("database system is ready to accept connections"))
      .start();

    const pgHost = pgContainer.getHost();
    const pgPort = pgContainer.getMappedPort(5432);

    // Set DATABASE_URL before creating pool so config loads correctly
    process.env.DATABASE_URL = `postgresql://test:test@${pgHost}:${pgPort}/test`;
    process.env.NODE_ENV = "test";

    // Dynamic imports to avoid triggering eager config loading before env vars are set
    const { reloadConfig } = await import("../../src/config.ts");
    reloadConfig();

    pgPool = new Pool({
      host: pgHost,
      port: pgPort,
      user: "test",
      password: "test",
      database: "test",
    });

    // Wait for Postgres to be ready
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // Test connection
    await pgPool.query("SELECT 1");
    console.log("Postgres connection established");

    const db = drizzle(pgPool, { schema });
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector;`);
    await drizzleMigrate(db, { migrationsFolder: "./drizzle" });
    console.log("Migrations completed");
  } catch (error) {
    console.error("Failed to start Postgres container:", error);
    throw error;
  }

  try {
    redisContainer = await new GenericContainer("redis:7-alpine")
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage("Ready to accept connections"))
      .start();

    const redisHost = redisContainer.getHost();
    const redisPort = redisContainer.getMappedPort(6379);

    process.env.REDIS_URL = `redis://${redisHost}:${redisPort}`;
    process.env.OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
    process.env.BITBUCKET_WEBHOOK_SECRET = "test-secret";

    console.log(`Redis test container started on ${redisHost}:${redisPort}`);
  } catch (error) {
    console.error("Failed to start Redis container:", error);
    throw error;
  }
}

export async function stopTestContainers(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }

  // No singleton pools to close — pools are passed explicitly since Phase 1 migration

  if (pgContainer) {
    await pgContainer.stop();
    pgContainer = null;
  }

  if (redisContainer) {
    await redisContainer.stop();
    redisContainer = null;
  }
}

export function getTestDb() {
  if (!pgPool) {
    throw new Error("Test containers not started. Call startTestContainers() first.");
  }
  return drizzle(pgPool, { schema });
}

export function getTestPool(): Pool {
  if (!pgPool) {
    throw new Error("Test containers not started. Call startTestContainers() first.");
  }
  return pgPool;
}
