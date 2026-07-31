import type { Redis } from "ioredis";

const CACHE_PREFIX = "kavalx:response-cache:";
const CACHE_TTL_S = 7 * 24 * 60 * 60;

interface CacheKey {
  filePath: string;
  chunkHash: string;
  rulesHash: string;
}

interface CachedResponse {
  prompt: string;
  response: string;
  timestamp: number;
  tokenCount: number;
}

function cacheKeyToString(key: CacheKey): string {
  return `${CACHE_PREFIX}${key.filePath}:${key.chunkHash}:${key.rulesHash}`;
}

export async function loadFromCache(redis: Redis, key: CacheKey): Promise<CachedResponse | null> {
  const data = await redis.get(cacheKeyToString(key));
  if (!data) return null;
  try {
    return JSON.parse(data) as CachedResponse;
  } catch {
    return null;
  }
}

export async function saveToCache(
  redis: Redis,
  key: CacheKey,
  prompt: string,
  response: string,
  tokenCount: number
): Promise<void> {
  const cached: CachedResponse = {
    prompt,
    response,
    timestamp: Date.now(),
    tokenCount,
  };
  await redis.setex(cacheKeyToString(key), CACHE_TTL_S, JSON.stringify(cached));
}
