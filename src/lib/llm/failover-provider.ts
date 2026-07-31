import { createChildLogger } from "../../observability/logger.ts";
import { failoverActivationsTotal, failoverState } from "../../observability/metrics.ts";
import type { LLMConfig, LLMMessage, LLMProvider, LLMResponse } from "./types.ts";

const logger = createChildLogger({ component: "failover-provider" });

// Simple async mutex. Only acquired around synchronous state mutations;
// never held across LLM calls so chat() stays parallel.
class Mutex {
  private locked = false;
  private queue: Array<() => void> = [];

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return () => this.release();
    }
    return new Promise<() => void>((resolve) => {
      this.queue.push(() => resolve(() => this.release()));
    });
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) next();
    else this.locked = false;
  }
}

interface FailoverOptions {
  primary: LLMProvider;
  fallback: LLMProvider;
  healthCheckIntervalMs?: number;
}

/**
 * Failover provider with automatic health-based switching.
 *
 * - state transitions are serialized via Mutex so overlapping chat()/healthCheck()
 *   mutations can't corrupt usingFallback / fallbackFailedOnce
 * - health check deduplication prevents concurrent health check storms
 * - each underlying provider has its own circuit breaker;
 *   failover sits above them so a tripped primary breaker does not block the fallback
 * - fallbackFailedOnce guard prevents infinite primary->fallback->primary loop
 */
export class FailoverProvider implements LLMProvider {
  private primary: LLMProvider;
  private fallback: LLMProvider;
  private usingFallback = false;
  private fallbackFailedOnce = false;
  private lastHealthCheck = 0;
  private healthCheckPromise: Promise<boolean> | null = null;
  private readonly healthCheckIntervalMs: number;
  private readonly stateMutex = new Mutex();

  constructor(options: FailoverOptions) {
    this.primary = options.primary;
    this.fallback = options.fallback;
    this.healthCheckIntervalMs = options.healthCheckIntervalMs ?? 30_000;
    failoverState.set({ provider: "primary" }, 0);
  }

  name(): string {
    return this.usingFallback ? `${this.fallback.name()}(failover)` : this.primary.name();
  }

  supportsTools(): boolean {
    return this.usingFallback ? this.fallback.supportsTools() : this.primary.supportsTools();
  }

  async healthCheck(): Promise<boolean> {
    if (this.healthCheckPromise) return this.healthCheckPromise;

    this.healthCheckPromise = this.runHealthCheck();
    try {
      return await this.healthCheckPromise;
    } finally {
      this.healthCheckPromise = null;
    }
  }

  private async runHealthCheck(): Promise<boolean> {
    const now = Date.now();
    if (now - this.lastHealthCheck < this.healthCheckIntervalMs) {
      return !this.usingFallback;
    }

    this.lastHealthCheck = now;
    const primaryHealthy = await this.primary.healthCheck();

    if (primaryHealthy) {
      const release = await this.stateMutex.acquire();
      try {
        if (this.usingFallback) {
          logger.info("Primary provider healthy, switching back");
          this.usingFallback = false;
          this.fallbackFailedOnce = false;
          failoverState.set({ provider: "primary" }, 0);
        }
      } finally {
        release();
      }
      return true;
    }

    const fallbackHealthy = await this.fallback.healthCheck();

    if (!fallbackHealthy) {
      logger.error("Both providers unhealthy");
      return false;
    }

    const release = await this.stateMutex.acquire();
    try {
      if (!this.usingFallback) {
        logger.warn("Primary provider unhealthy, switching to fallback");
        this.usingFallback = true;
        failoverActivationsTotal.inc();
        failoverState.set({ provider: "fallback" }, 1);
        this.fallbackFailedOnce = false;
      }
    } finally {
      release();
    }

    return true;
  }

  async chat(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    return this.chatInner(messages, cfg);
  }

  private async chatInner(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    const provider = this.usingFallback ? this.fallback : this.primary;

    try {
      return await provider.chat(messages, cfg);
    } catch (error) {
      const errorMsg = (error as Error).message;
      const triedFallback = provider === this.fallback;

      const release = await this.stateMutex.acquire();
      try {
        if (triedFallback) {
          this.fallbackFailedOnce = true;
          if (this.usingFallback) {
            this.usingFallback = false;
            failoverState.set({ provider: "primary" }, 0);
          }
          logger.error(
            { error: errorMsg, provider: this.fallback.name() },
            "Fallback provider failed"
          );
          throw error;
        }

        if (this.fallbackFailedOnce) {
          logger.error({ primaryError: errorMsg }, "Primary failed again after fallback failure");
          throw error;
        }

        logger.warn(
          { error: errorMsg, primaryProvider: this.primary.name() },
          "Primary failed, trying fallback"
        );
        this.usingFallback = true;
        failoverActivationsTotal.inc();
        failoverState.set({ provider: "fallback" }, 1);
      } finally {
        release();
      }

      try {
        const result = await this.fallback.chat(messages, cfg);
        logger.info("Fallback provider succeeded");
        return result;
      } catch (fallbackError) {
        const release2 = await this.stateMutex.acquire();
        try {
          this.fallbackFailedOnce = true;
          if (this.usingFallback) {
            this.usingFallback = false;
            failoverState.set({ provider: "primary" }, 0);
          }
          logger.error(
            { primaryError: errorMsg, fallbackError: (fallbackError as Error).message },
            "Both providers failed - resetting to primary"
          );
        } finally {
          release2();
        }
        throw fallbackError;
      }
    }
  }

  isUsingFallback(): boolean {
    return this.usingFallback;
  }

  shutdown(): void {
    // Per-provider breakers are owned by the underlying providers.
  }
}
