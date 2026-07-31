import type { Queue } from "bullmq";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Pool } from "pg";
import { createApp } from "@/app";
import type { Config } from "@/config";
import { getConfig } from "@/config";
import type { DatabaseContext } from "@/contexts/database-context";
import { createDatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";
import { createLLMContext } from "@/contexts/llm-context";
import type { ObservabilityContext } from "@/contexts/observability-context";
import { createObservabilityContext } from "@/contexts/observability-context";
import type { QueueContext } from "@/contexts/queue-context";
import { createQueueContext } from "@/contexts/queue-context";
import { createPools } from "@/db/client";
import { initLogger } from "@/observability/logger";
import { createQueue, createRedisConnection } from "@/queue/connection";
import type { Workers } from "@/workers";
import { startAllWorkers } from "@/workers";

export interface AppRuntime {
  config: Config;
  httpPool: Pool;
  workerPool: Pool;
  redis: Redis;
  reviewQueue: Queue;
  feedbackQueue: Queue;
  consolidationQueue: Queue;
  dbCtx: DatabaseContext;
  queueCtx: QueueContext;
  llmCtx: LLMContext;
  observabilityCtx: ObservabilityContext;
  app: FastifyInstance;
  startWorkers(): Promise<Workers>;
}

export async function buildApp(): Promise<AppRuntime> {
  const config = getConfig();
  initLogger(config);
  const { httpPool, workerPool } = createPools(config);
  const redis = createRedisConnection(config.REDIS_URL);

  const reviewQueue = createQueue("review", redis);
  const feedbackQueue = createQueue("feedback", redis);
  const consolidationQueue = createQueue("consolidation", redis);

  const dbCtx = createDatabaseContext(httpPool, workerPool, redis);
  const queueCtx = createQueueContext(reviewQueue, feedbackQueue, consolidationQueue);
  const llmCtx = await createLLMContext(config, redis);
  const observabilityCtx = createObservabilityContext(workerPool);

  const app = await createApp({
    config,
    dbCtx,
    queueCtx,
    llmCtx,
    observabilityCtx,
  });

  return {
    config,
    httpPool,
    workerPool,
    redis,
    reviewQueue,
    feedbackQueue,
    consolidationQueue,
    dbCtx,
    queueCtx,
    llmCtx,
    observabilityCtx,
    app,
    startWorkers: () =>
      startAllWorkers({
        redis,
        httpPool,
        dbCtx,
        llmCtx,
        observabilityCtx,
        config,
      }),
  };
}
