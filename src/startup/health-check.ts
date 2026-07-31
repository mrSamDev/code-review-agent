import type { Redis } from "ioredis";
import type { Logger } from "pino";
import type { DatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";

export async function runStartupHealthChecks(
  logger: Logger,
  dbCtx: DatabaseContext,
  redis: Redis,
  llmCtx: LLMContext
): Promise<void> {
  const [dbOk, redisOk] = await Promise.all([
    Promise.race([
      dbCtx.httpDb.execute("SELECT 1" as never).then(() => true),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("DB health check timeout")), 5_000)
      ),
    ]).catch(() => false),
    redis
      .ping()
      .then(() => true)
      .catch(() => false),
  ]);

  if (!dbOk) {
    logger.fatal("Postgres unreachable at startup");
    process.exit(1);
  }
  if (!redisOk) {
    logger.fatal("Redis unreachable at startup");
    process.exit(1);
  }

  llmCtx.llm.healthCheck().then((ok) => {
    if (ok) {
      logger.info("LLM provider reachable at startup");
    } else {
      logger.warn("LLM provider unreachable at startup — failover will activate if configured");
    }
  });
}
