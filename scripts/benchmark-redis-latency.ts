#!/usr/bin/env node

import { Redis } from "ioredis";

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const ITERATIONS = 1000;
const KEY = "bench:latency";
const VALUE = "x".repeat(100); // 100-byte payload

async function main(): Promise<void> {
  console.log(`\n🔍 Benchmarking Redis round-trip latency`);
  console.log(`   Redis URL: ${REDIS_URL}`);
  console.log(`   Iterations: ${ITERATIONS}\n`);

  const redis = new Redis(REDIS_URL, {
    maxRetriesPerRequest: 3,
    retryStrategy: () => null,
  });

  // Warmup
  await redis.set(KEY, VALUE);
  await redis.get(KEY);

  const latencies: number[] = [];

  for (let i = 0; i < ITERATIONS; i++) {
    const start = process.hrtime.bigint();

    await redis.set(`${KEY}:${i}`, VALUE);
    await redis.get(`${KEY}:${i}`);

    const end = process.hrtime.bigint();
    const elapsedNs = Number(end - start);
    latencies.push(elapsedNs / 1_000_000); // convert to ms
  }

  // Cleanup
  const keys = Array.from({ length: ITERATIONS }, (_, i) => `${KEY}:${i}`);
  await redis.del(...keys);
  await redis.quit();

  latencies.sort((a, b) => a - b);
  const min = latencies[0];
  const max = latencies[latencies.length - 1];
  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const p99Index = Math.floor(ITERATIONS * 0.99);
  const p99 = latencies[p99Index];

  console.log("📊 Latency results (SET + GET per iteration):\n");
  console.log(`   Count:     ${ITERATIONS}`);
  console.log(`   Min:       ${min.toFixed(3)}ms`);
  console.log(`   Max:       ${max.toFixed(3)}ms`);
  console.log(`   Avg:       ${avg.toFixed(3)}ms`);
  console.log(`   P99:       ${p99.toFixed(3)}ms`);
  console.log("");

  // Worst-case overhead per review
  const overheadPerChunk = 2; // acquire + release
  const chunksPerReview = 5;
  const roundTripsPerReview = overheadPerChunk * chunksPerReview;

  console.log("📋 Review overhead analysis:\n");
  console.log(`   Chunks per review:        ${chunksPerReview}`);
  console.log(`   Round-trips per chunk:    ${overheadPerChunk} (acquire + release)`);
  console.log(`   Total round-trips:        ${roundTripsPerReview}`);
  console.log(`   Worst-case (avg):         ${(roundTripsPerReview * avg).toFixed(3)}ms`);
  console.log(`   Worst-case (p99):         ${(roundTripsPerReview * p99).toFixed(3)}ms`);
  console.log("");

  if (avg < 1) {
    console.log("   ✅ Overhead negligible (<1ms avg). Process-local fast path NOT needed.");
  } else if (avg < 5) {
    console.log("   ⚠️  Modest overhead (1-5ms avg). Acceptable for current volume.");
    console.log("       Consider process-local fast path if review volume grows 10x.");
  } else {
    console.log("   ❌ High overhead (>5ms avg). Process-local fast path recommended.");
    console.log("       Implement local cached semaphore with periodic Redis sync.");
  }

  console.log("");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
