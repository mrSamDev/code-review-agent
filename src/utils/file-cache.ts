import type { Redis } from "ioredis";

const PREFIX = "kavalx:file-cache:";
const TTL_S = 7 * 24 * 60 * 60; // 7 days

export function fileCacheKey(
  repo: string,
  commitHash: string,
  filePath: string
): string {
  return `${PREFIX}${repo}:${commitHash}:${filePath}`;
}

export async function getCachedFile(
  redis: Redis,
  repo: string,
  commitHash: string,
  filePath: string
): Promise<string | null> {
  return redis.get(fileCacheKey(repo, commitHash, filePath));
}

export async function setCachedFile(
  redis: Redis,
  repo: string,
  commitHash: string,
  filePath: string,
  content: string
): Promise<void> {
  await redis.setex(fileCacheKey(repo, commitHash, filePath), TTL_S, content);
}
