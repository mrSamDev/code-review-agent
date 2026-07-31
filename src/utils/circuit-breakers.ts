import { CircuitBreaker } from "@/utils/circuit-breaker";

// Per-provider circuit breakers live inside each LLM provider.
// Do NOT add a shared LLM breaker here — a shared breaker crosses
// heterogeneous failure domains and lets one slow provider kill all traffic.

export const bitbucketBreaker = new CircuitBreaker("bitbucket", {
  errorThresholdPercentage: 50,
  volumeThreshold: 5,
  resetTimeout: 60_000,
  rollingCountTimeout: 60_000,
});

export const githubBreaker = new CircuitBreaker("github", {
  errorThresholdPercentage: 50,
  volumeThreshold: 5,
  resetTimeout: 60_000,
  rollingCountTimeout: 60_000,
});
