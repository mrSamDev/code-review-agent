import { type Job, Queue } from "bullmq";
import { Redis } from "ioredis";

import { getConfig } from "@/config";

export type { Job };

export function createRedisConnection(url: string): Redis {
  return new Redis(url, {
    maxRetriesPerRequest: null,
    retryStrategy: (times) => {
      if (times > 5) return null;
      return Math.min(times * 200, 2000);
    },
  });
}

export function createWorkerConnection(url: string): Redis {
  return createRedisConnection(url);
}

export function createQueue(name: string, connection: Redis): Queue {
  const config = getConfig();
  return new Queue(name, {
    connection,
    defaultJobOptions: {
      removeOnComplete: {
        count: 100,
      },
      removeOnFail: {
        count: 1000,
      },
      attempts: config.QUEUE_ATTEMPTS,
      backoff: {
        type: config.QUEUE_BACKOFF_TYPE,
        delay: config.QUEUE_BACKOFF_DELAY,
      },
    },
  });
}

export async function closeQueue(queue: Queue): Promise<void> {
  await queue.close();
}

export async function closeRedis(redis: Redis): Promise<void> {
  await redis.quit();
}

// Dead letter queue helpers
export async function getFailedJobs(queue: Queue, start = 0, end = 100): Promise<Job[]> {
  return queue.getJobs(["failed"], start, end, true);
}

export async function retryFailedJob(job: Job): Promise<void> {
  await job.retry();
}

export async function discardFailedJob(job: Job): Promise<void> {
  await job.discard();
}
