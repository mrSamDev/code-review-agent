import type { Redis } from "ioredis";
import type { Pool } from "pg";
import { createDb, type Db } from "@/db/client";

export interface DatabaseContext {
  db: Db;
  httpDb: Db;
  redis: Redis;
}

export function createDatabaseContext(
  httpPool: Pool,
  workerPool: Pool,
  redis: Redis
): DatabaseContext {
  return {
    db: createDb(workerPool),
    httpDb: createDb(httpPool),
    redis,
  };
}
