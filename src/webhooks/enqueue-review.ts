import type { Queue } from "bullmq";
import type { Redis } from "ioredis";
import type { EventBuffer } from "@/observability/event-buffer";
import { getLogger } from "@/observability/logger";
import type { WebhookPayload } from "@/platform/types";
import { enqueueReviewJob } from "@/queue/enqueue";
import { attempt } from "@/utils/result";
import { storeEvent } from "@/webhooks/event-store";

const _logger = getLogger();

export async function dedupeDelivery(redis: Redis, deliveryId: string): Promise<boolean> {
  const ok = await redis.set(`delivery:${deliveryId}`, "1", "EX", 86400, "NX");
  return !!ok;
}

export async function enqueueReviewFromWebhook(
  queue: Queue,
  redis: Redis,
  eventBuffer: EventBuffer,
  payload: WebhookPayload,
  deliveryId: string
) {
  const isNew = await dedupeDelivery(redis, deliveryId);
  if (!isNew) {
    return { received: true, deduped: true, prId: payload.prId };
  }

  storeEvent({
    eventKey: payload.eventKey,
    payload: payload as unknown as Record<string, unknown>,
    validated: true,
    processed: true,
  });

  const [error] = await attempt(() =>
    enqueueReviewJob(queue, redis, eventBuffer, {
      repo: payload.repo,
      prId: String(payload.prId),
      commitSha: payload.commitHash,
      authorId: payload.authorAccountId,
      diffHref: payload.diffHref,
      authorAccountId: payload.authorAccountId,
      authorName: payload.authorName,
      eventKey: payload.eventKey,
      platform: payload.platform,
    })
  );

  if (error) throw error;

  return { received: true, prId: payload.prId };
}
