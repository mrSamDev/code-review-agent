import { drizzle } from "drizzle-orm/node-postgres";
import type { PoolClient } from "pg";
import { Pool } from "pg";

import * as schema from "@/memory/schema";

export type Db = ReturnType<typeof drizzle>;

export type { Pool };

export function createPool(connectionString: string, max: number): Pool {
  return new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000, // 10s to acquire a connection (up from 5s)
  });
}

export function createPools(config: {
  DATABASE_URL: string;
  DB_POOL_HTTP?: number;
  DB_POOL_WORKER?: number;
}): {
  httpPool: Pool;
  workerPool: Pool;
} {
  const httpPool = createPool(config.DATABASE_URL, config.DB_POOL_HTTP ?? 8);
  const workerPool = createPool(config.DATABASE_URL, config.DB_POOL_WORKER ?? 30);
  return { httpPool, workerPool };
}

export function createMigrationPool(config: { DATABASE_URL: string }): Pool {
  return createPool(config.DATABASE_URL, 5);
}

export function createDb(pool: Pool): Db {
  return drizzle(pool, { schema });
}

/**
 * Configure HNSW for each new worker connection.
 * Silently skips if pgvector not installed yet.
 */
async function configureConnectionForVectorSearch(client: PoolClient): Promise<void> {
  try {
    await client.query("SET hnsw.ef_search = 100");
  } catch {
    // pgvector may not be installed yet (migration pending)
  }
}

export function createVectorPool(connectionString: string, max: number): Pool {
  const pool = new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  pool.on("connect", (client) => {
    void configureConnectionForVectorSearch(client);
  });

  return pool;
}

export async function getDbClient(pool: Pool): Promise<{
  client: PoolClient;
  db: Db;
  [Symbol.asyncDispose](): Promise<void>;
}> {
  const client = await pool.connect();
  const dbClient = drizzle(client, { schema }) as unknown as Db;
  return {
    client,
    db: dbClient,
    async [Symbol.asyncDispose]() {
      client.release();
    },
  };
}

export async function closePools(httpPool: Pool, workerPool: Pool): Promise<void> {
  await httpPool.end();
  await workerPool.end();
}
