import type { Redis } from "ioredis";
import { createBitbucketPlatform } from "@/platform/bitbucket";
import { createGitHubPlatform } from "@/platform/github";
import type { PlatformClient, PlatformName } from "@/platform/types";
import { RedisSemaphore } from "@/utils/redis-semaphore";
import { Semaphore, type SemaphoreContract } from "@/utils/semaphore";

export interface PlatformContext {
  platform: PlatformClient;
  commentPostSemaphore: SemaphoreContract;
}

export function createPlatformContext(platform: PlatformName, redis?: Redis): PlatformContext {
  const client = platform === "github" ? createGitHubPlatform() : createBitbucketPlatform(redis);
  return {
    platform: client,
    commentPostSemaphore: redis
      ? new RedisSemaphore(redis, "comment-post", { maxConcurrency: 3 })
      : new Semaphore(3),
  };
}
