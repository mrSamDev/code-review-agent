import type { Redis } from "ioredis";
import type { Config } from "@/config";
import { LLMClient } from "@/lib/llm/client";
import { createProvider } from "@/lib/llm/factory";
import { RedisSemaphore } from "@/utils/redis-semaphore";

export interface LLMContext {
  llm: LLMClient;
  semaphore: RedisSemaphore;
}

export function createLLMContext(config: Config, redis: Redis): LLMContext {
  const llm = new LLMClient(createProvider(config));
  const semaphore = new RedisSemaphore(redis, "llm-concurrency", {
    maxConcurrency: config.CHUNK_CONCURRENCY,
    acquireTimeoutMs: 60_000,
  });

  return { llm, semaphore };
}
