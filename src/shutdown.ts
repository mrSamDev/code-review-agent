import closeWithGrace from "close-with-grace";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Pool } from "pg";
import type { ObservabilityContext } from "@/contexts/observability-context";
import { closePools } from "@/db/client";
import { getLogger } from "@/observability/logger";
import { closeRedis } from "@/queue/connection";
import { stopWorker, type WorkerHandle } from "@/queue/workers";

export interface ShutdownDeps {
  app: FastifyInstance;
  observabilityCtx: ObservabilityContext;
  shutdownTimers: Array<ReturnType<typeof setInterval>>;
  workers: {
    review: WorkerHandle;
    feedback: WorkerHandle;
    analytics: WorkerHandle;
  };
  httpPool: Pool;
  workerPool: Pool;
  redis: Redis;
}

export function registerShutdown(deps: ShutdownDeps): void {
  const { app, observabilityCtx, shutdownTimers, workers, httpPool, workerPool, redis } = deps;
  const logger = getLogger();

  closeWithGrace({ delay: 90000 }, async ({ signal, err }: { signal?: string; err?: Error }) => {
    if (err) {
      logger.error({ err }, "Shutting down due to error");
    }

    logger.info({ signal }, "Shutting down");

    try {
      await observabilityCtx.eventBuffer.flush();
    } catch (err) {
      logger.warn({ err }, "Final event flush failed");
    }

    for (const timer of shutdownTimers) {
      clearInterval(timer);
    }

    observabilityCtx.eventBuffer.stop();

    await Promise.all([
      stopWorker(workers.review, 65000),
      stopWorker(workers.feedback, 10000),
      stopWorker(workers.analytics, 10000),
    ]);

    await app.close();
    await closePools(httpPool, workerPool);
    await closeRedis(redis);
    logger.info("Shutdown complete");
  });
}
