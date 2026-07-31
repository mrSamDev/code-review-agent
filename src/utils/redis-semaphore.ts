import type { Redis } from "ioredis";
import { createChildLogger } from "@/observability/logger";
import { semaphoreAvailableSlots } from "@/observability/metrics";
import type { SemaphoreContract } from "@/utils/semaphore";
import { ACQUIRE_SCRIPT, EXTEND_SCRIPT, RELEASE_SCRIPT } from "./redis-semaphore/scripts.ts";

const logger = createChildLogger({ component: "redis-semaphore" });

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomToken(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${process.pid}`;
}

export interface RedisSemaphoreOptions {
  maxConcurrency: number;
  acquireTimeoutMs?: number;
  retryIntervalMs?: number;
  slotTtlMs?: number;
}

export class RedisSemaphore implements SemaphoreContract {
  readonly maxConcurrency: number;
  private readonly redis: Redis;
  private readonly key: string;
  private readonly acquireTimeoutMs: number;
  private readonly retryIntervalMs: number;
  private readonly slotTtlMs: number;

  constructor(redis: Redis, name: string, options: RedisSemaphoreOptions) {
    this.redis = redis;
    this.key = `semaphore:${name}`;
    this.maxConcurrency = options.maxConcurrency;
    this.acquireTimeoutMs = options.acquireTimeoutMs ?? 30_000;
    this.retryIntervalMs = options.retryIntervalMs ?? 100;
    this.slotTtlMs = options.slotTtlMs ?? 60_000;

    if (this.maxConcurrency < 1) {
      throw new Error(`maxConcurrency must be >= 1, got ${this.maxConcurrency}`);
    }
  }

  async acquire(): Promise<() => Promise<void>> {
    const startTime = Date.now();
    const token = randomToken();

    while (Date.now() - startTime < this.acquireTimeoutMs) {
      const acquired = await this.redis.eval(
        ACQUIRE_SCRIPT,
        1,
        this.key,
        Date.now(),
        token,
        this.maxConcurrency,
        this.slotTtlMs
      );

      if (acquired === 1) {
        logger.debug({ key: this.key, token }, "Semaphore slot acquired");
        return () => this.release(token);
      }

      await sleep(this.retryIntervalMs);
    }

    throw new Error(`Semaphore acquire timeout after ${this.acquireTimeoutMs}ms`);
  }

  async extend(token: string): Promise<void> {
    const extended = await this.redis.eval(
      EXTEND_SCRIPT,
      1,
      this.key,
      Date.now(),
      token,
      this.slotTtlMs
    );
    if (extended !== 1) {
      logger.warn({ key: this.key, token }, "Failed to extend semaphore slot");
    }
  }

  private async release(token: string): Promise<void> {
    try {
      await this.redis.eval(RELEASE_SCRIPT, 1, this.key, token);
      logger.debug({ key: this.key, token }, "Semaphore slot released");
    } catch (error) {
      logger.error(
        { key: this.key, token, err: (error as Error).message },
        "Semaphore release failed"
      );
    }
  }

  async with<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await fn();
    } finally {
      await release();
    }
  }

  async available(): Promise<number> {
    try {
      const now = Date.now();
      await this.redis.zremrangebyscore(this.key, 0, now - 1);
      const current = await this.redis.zcard(this.key);
      return Math.max(0, this.maxConcurrency - current);
    } catch {
      return 0;
    }
  }

  async exportMetrics(): Promise<void> {
    const slots = await this.available();
    semaphoreAvailableSlots.set({ name: this.key }, slots);
  }

  async reset(): Promise<void> {
    await this.redis.del(this.key);
    logger.info({ key: this.key }, "Semaphore reset");
  }

  async destroy(): Promise<void> {
    await this.redis.del(this.key);
    logger.info({ key: this.key }, "Semaphore destroyed");
  }
}
