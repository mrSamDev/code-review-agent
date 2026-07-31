import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import type { DatabaseContext } from "@/contexts/database-context";
import type { ObservabilityContext } from "@/contexts/observability-context";
import type { QueueContext } from "@/contexts/queue-context";
import { createChildLogger } from "@/observability/logger";
import { adaptBitbucketWebhook } from "@/platform/bitbucket";
import { repoHash } from "@/utils/repo-hash";
import { enqueueReviewFromWebhook } from "@/webhooks/enqueue-review";
import { isOutcomeEvent, shouldTriggerReview } from "@/webhooks/event-policy";
import { storeEvent } from "@/webhooks/event-store";
import { createOutcomeHandlers } from "@/webhooks/outcome-handlers";
import { type BBEventKey, BBWebhookPayloadSchema } from "@/webhooks/types";
import { validateBitbucketSignature } from "@/webhooks/validate-signature";

const logger = createChildLogger({ component: "bitbucket-webhook" });

export async function registerBitbucketWebhook(
  app: FastifyInstance,
  dbCtx: DatabaseContext,
  queueCtx: QueueContext,
  observabilityCtx: ObservabilityContext
) {
  const outcomeHandlers = createOutcomeHandlers(dbCtx);

  app.post(
    "/webhook/bitbucket",
    {
      preHandler: [
        validateBitbucketSignature,
        (req, _reply, done) => {
          req.raw.setTimeout(30_000, () => {
            req.raw.destroy(new Error("Webhook request timed out after 30s"));
          });
          done();
        },
      ],
    },
    async (req, reply) => handleBitbucketWebhook(req, reply, outcomeHandlers, queueCtx, dbCtx, observabilityCtx),
  );
}

async function handleBitbucketWebhook(
  req: FastifyRequest,
  reply: FastifyReply,
  outcomeHandlers: ReturnType<typeof createOutcomeHandlers>,
  queueCtx: QueueContext,
  dbCtx: DatabaseContext,
  observabilityCtx: ObservabilityContext,
): Promise<void> {
  const eventKey = req.headers["x-event-key"] as string;

  const parsed = BBWebhookPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    logger.warn({ errors: parsed.error.flatten() }, "Invalid webhook payload");
    return reply.status(400).send({ error: "invalid_payload" });
  }

  const pullrequest = parsed.data.pullrequest;

  if (!shouldTriggerReview(eventKey) && !isOutcomeEvent(eventKey)) {
    storeEvent({ eventKey, payload: parsed.data, validated: true, processed: false });
    return reply.send({ ignored: true, event: eventKey });
  }

  if (isOutcomeEvent(eventKey)) {
    return handleOutcomeEvent(reply, eventKey, parsed.data, outcomeHandlers);
  }

  return handleReviewEvent(req, reply, parsed.data, eventKey, queueCtx, dbCtx, observabilityCtx);
}

async function handleOutcomeEvent(
  reply: FastifyReply,
  eventKey: string,
  data: z.infer<typeof BBWebhookPayloadSchema>,
  outcomeHandlers: ReturnType<typeof createOutcomeHandlers>,
): Promise<void> {
  const { pullrequest, repository, actor, comment } = data;
  storeEvent({ eventKey, payload: data, validated: true, processed: true });

  const handler = outcomeHandlers[eventKey];
  if (!handler) {
    logger.warn({ eventKey }, "No handler for outcome event");
    return reply.send({ received: true, prId: pullrequest!.id, event: eventKey });
  }

  const username = actor.display_name || actor.account_id || "unknown";
  try {
    await handler({
      repo: repository.full_name,
      prId: pullrequest!.id,
      commentId: comment?.id ?? undefined,
      filePath: comment?.inline?.path,
      lineNumber: comment?.inline?.to,
      author: username,
      content: comment?.content?.raw,
      resolver: username,
    });
  } catch (error) {
    logger.error({ eventKey, error: (error as Error).message }, "Failed to process comment event");
  }

  return reply.send({ received: true, prId: pullrequest!.id, event: eventKey });
}

async function handleReviewEvent(
  req: FastifyRequest,
  reply: FastifyReply,
  data: z.infer<typeof BBWebhookPayloadSchema>,
  eventKey: string,
  queueCtx: QueueContext,
  dbCtx: DatabaseContext,
  observabilityCtx: ObservabilityContext,
): Promise<void> {
  const deliveryId =
    (req.headers["x-request-uuid"] as string) || `${repoHash(data)}:${Date.now()}`;
  const wl = adaptBitbucketWebhook(data, eventKey as BBEventKey);

  try {
    const result = await enqueueReviewFromWebhook(
      queueCtx.queue.review,
      dbCtx.redis,
      observabilityCtx.eventBuffer,
      wl,
      deliveryId
    );
    return reply.send(result);
  } catch (error) {
    logger.error({ eventKey, prId: wl.prId, error: (error as Error).message }, "Failed to enqueue review job");
    return reply.status(503).send({ error: "queue_unavailable" });
  }
}
