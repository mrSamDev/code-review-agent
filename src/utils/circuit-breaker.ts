import { createRequire } from "node:module";
import { createChildLogger } from "@/observability/logger";
import {
  circuitBreakerClientErrorsTotal,
  circuitBreakerRetryableErrorsTotal,
  circuitBreakerState,
} from "@/observability/metrics";

const require = createRequire(import.meta.url);
const _Opossum: typeof import("opossum") = require("opossum");
type OpossumBreaker = InstanceType<typeof _Opossum>;

const logger = createChildLogger({ component: "circuit-breaker" });

export interface BreakerOptions {
  errorThresholdPercentage?: number;
  resetTimeout?: number;
  rollingCountTimeout?: number;
  rollingCountBuckets?: number;
  volumeThreshold?: number;
  timeout?: number | false;
}

const RETRYABLE_STATUS_CODES = new Set([429, 502, 503, 504]);
const RETRYABLE_MESSAGE_PATTERNS = [
  "timeout",
  "rate limit",
  "network",
  "econnrefused",
  "econnreset",
  "etimedout",
  "too many requests",
  "service unavailable",
  "bad gateway",
];
const RETRYABLE_STATUS_REGEX = /\b(429|502|503|504)\b/;

export function isRetryableError(error: unknown): boolean {
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (RETRYABLE_STATUS_REGEX.test(msg)) return true;
    return RETRYABLE_MESSAGE_PATTERNS.some((pattern) => msg.includes(pattern));
  }

  if (error && typeof error === "object") {
    const obj = error as Record<string, unknown>;
    const status =
      typeof obj.statusCode === "number"
        ? obj.statusCode
        : typeof obj.status === "number"
          ? obj.status
          : 0;
    return RETRYABLE_STATUS_CODES.has(status);
  }

  return false;
}

export function isClientError(error: unknown): boolean {
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes("bad request") ||
      msg.includes("validation") ||
      msg.includes("unauthorized") ||
      msg.includes("forbidden") ||
      msg.includes("not found") ||
      msg.includes("invalid")
    );
  }
  return false;
}

export class CircuitBreaker {
  readonly name: string;
  private breaker: OpossumBreaker;

  constructor(name: string, options: BreakerOptions = {}) {
    this.name = name;
    // Each provider instantiates its own breaker, so failures are scoped per provider.
    // If you need per-operation granularity (e.g. list-repos vs post-comment),
    // create separate CircuitBreaker instances with distinct names.
    this.breaker = new _Opossum(async (fn: () => Promise<unknown>) => fn(), {
      name,
      errorThresholdPercentage: options.errorThresholdPercentage ?? 50,
      resetTimeout: options.resetTimeout ?? 30_000,
      rollingCountTimeout: options.rollingCountTimeout ?? 10_000,
      rollingCountBuckets: options.rollingCountBuckets ?? 10,
      volumeThreshold: options.volumeThreshold ?? 3,
      timeout: options.timeout ?? 30_000,
      // Don't count client errors or non-retryable errors toward circuit open.
      // 4xx = bad input, not service down. Non-retryable = something we can't fix by retrying.
      errorFilter: (err: unknown) => isClientError(err) || !isRetryableError(err),
    });

    this.breaker.on("open", () => {
      logger.error({ breaker: name }, "Circuit breaker opened");
      circuitBreakerState.set({ name }, 1);
    });

    this.breaker.on("close", () => {
      logger.info({ breaker: name }, "Circuit breaker closed");
      circuitBreakerState.set({ name }, 0);
    });

    this.breaker.on("halfOpen", () => {
      logger.info({ breaker: name }, "Circuit breaker half-open");
      circuitBreakerState.set({ name }, 0.5);
    });

    this.breaker.on("reject", (err: unknown) => {
      logger.warn({ breaker: name, error: err }, "Circuit breaker rejected call");
    });

    this.breaker.on("timeout", (err: unknown) => {
      logger.warn({ breaker: name, error: err }, "Circuit breaker timeout");
    });
  }

  async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await (this.breaker.fire(fn) as Promise<T>);
    } catch (error) {
      if (isClientError(error)) {
        logger.debug({ breaker: this.name, error }, "Client error, not counting toward breaker");
        circuitBreakerClientErrorsTotal.inc({ breaker: this.name });
        throw error;
      }
      if (!isRetryableError(error)) {
        logger.debug(
          { breaker: this.name, error },
          "Non-retryable error, not counting toward breaker"
        );
      } else {
        circuitBreakerRetryableErrorsTotal.inc({ breaker: this.name });
      }
      throw error;
    }
  }

  shutdown(): void {
    this.breaker.shutdown();
  }

  get opened(): boolean {
    return this.breaker.opened;
  }

  get closed(): boolean {
    return this.breaker.closed;
  }

  get halfOpen(): boolean {
    return this.breaker.halfOpen;
  }
}
