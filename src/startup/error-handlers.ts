import type { Redis } from "ioredis";
import type { Pool } from "pg";
import type { Logger } from "pino";

export function attachErrorHandlers(
  logger: Logger,
  httpPool: Pool,
  workerPool: Pool,
  redis: Redis
) {
  httpPool.on("error", (err) => logger.error({ err }, "HTTP pool error"));
  workerPool.on("error", (err) => logger.error({ err }, "Worker pool error"));
  redis.on("error", (err) => logger.error({ err }, "Redis error"));
}
