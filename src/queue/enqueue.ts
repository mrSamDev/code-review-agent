import { randomUUID } from "node:crypto";
import type { Job, Queue } from "bullmq";
import type { Redis } from "ioredis";
import { getConfig } from "@/config";
import type { EventBuffer } from "@/observability/event-buffer";
import { getLogger } from "@/observability/logger";
import { reviewJobsTotal } from "@/observability/metrics";
import { emitEvent } from "@/observability/runtime-events";
import { traceAls } from "@/observability/trace-context";

const logger = getLogger();

const DEDUP_TTL_S = 3600;

export async function enqueueReviewJob(
  reviewQueue: Queue,
  redis: Redis,
  eventBuffer: EventBuffer,
  data: {
    repo: string;
    prId: string;
    commitSha: string;
    authorId?: string;
    diffHref?: string;
    authorAccountId?: string;
    authorName?: string;
    eventKey?: string;
    platform?: string;
  }
): Promise<{ job: Job | null; isRequeue: boolean }> {
  const config = getConfig();
  const counts = await reviewQueue.getJobCounts();
  const pending = (counts.waiting || 0) + (counts.active || 0);
  if (pending > config.QUEUE_MAX_DEPTH) {
    logger.error({ pending, prId: data.prId }, "Review queue at capacity");
    throw new Error("queue_at_capacity");
  }

  const traceId = randomUUID();

  const dedupKey = `review:dedup:${data.repo}:${data.prId}:${data.commitSha}`;
  const dedup = await redis.set(dedupKey, "1", "EX", DEDUP_TTL_S, "NX");
  if (!dedup) {
    logger.info(
      { repo: data.repo, prId: data.prId, commitSha: data.commitSha },
      "Review already queued for this commit"
    );
    return { job: null, isRequeue: true };
  }

  const _traceCtx = traceAls.run(
    {
      traceId,
      reviewId: dedupKey,
      workerId: "enqueuer",
      attemptNumber: 0,
      eventBuffer,
    },
    () => {
      emitEvent({
        type: "review_queued",
        metadata: {
          repo: data.repo,
          prId: data.prId,
          commitSha: data.commitSha,
        },
      });
    }
  );

  try {
    const job = await reviewQueue.add(
      "review",
      {
        ...data,
        traceId,
      },
      {
        attempts: config.QUEUE_ATTEMPTS,
        backoff: {
          type: config.QUEUE_BACKOFF_TYPE,
          delay: config.QUEUE_BACKOFF_DELAY,
        },
        removeOnComplete: { age: 3600 },
        removeOnFail: { age: 86400 },
      }
    );

    reviewJobsTotal.inc({ status: "queued" });

    logger.info({ jobId: job.id, ...data }, "Review job enqueued");
    return { job, isRequeue: false };
  } catch (err) {
    await redis.del(dedupKey);
    throw err;
  }
}
