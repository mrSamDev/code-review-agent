import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import type { DatabaseContext } from "@/contexts/database-context";
import type { ObservabilityContext } from "@/contexts/observability-context";
import type { QueueContext } from "@/contexts/queue-context";
import { createChildLogger } from "@/observability/logger";
import { adaptGitHubWebhook } from "@/platform/github";
import { repoHash } from "@/utils/repo-hash";
import { enqueueReviewFromWebhook } from "@/webhooks/enqueue-review";
import { isOutcomeEvent, shouldTriggerReview } from "@/webhooks/event-policy";
import { storeEvent } from "@/webhooks/event-store";
import { GHWebhookPayloadSchema } from "@/webhooks/types";
import { validateGitHubSignature } from "@/webhooks/validate-github";

const logger = createChildLogger({ component: "github-webhook" });

export async function registerGitHubWebhook(
  app: FastifyInstance,
  dbCtx: DatabaseContext,
  queueCtx: QueueContext,
  observabilityCtx: ObservabilityContext
) {
  app.post(
    "/webhook/github",
    {
      preHandler: [
        validateGitHubSignature,
        (req, _reply, done) => {
          req.raw.setTimeout(30_000, () => {
            req.raw.destroy(new Error("Webhook request timed out after 30s"));
          });
          done();
        },
      ],
    },
    async (req, reply) => handleGitHubWebhook(req, reply, queueCtx, dbCtx, observabilityCtx),
  );
}

function logWebhookReceived(
  eventKey: string,
  deliveryId: string,
  headerEvent: string,
  data: z.infer<typeof GHWebhookPayloadSchema>,
): void {
  logger.info(
    {
      eventKey,
      deliveryId,
      headerEvent,
      action: data.action,
      repo: data.repository.full_name,
      prNumber: data.pull_request?.number,
    },
    "GitHub webhook schema valid"
  );
}

async function handleGitHubWebhook(
  req: FastifyRequest,
  reply: FastifyReply,
  queueCtx: QueueContext,
  dbCtx: DatabaseContext,
  observabilityCtx: ObservabilityContext,
): Promise<void> {
  const headerEvent = req.headers["x-github-event"] as string;
  const deliveryId = (req.headers["x-github-delivery"] as string) || "unknown";

  const parsed = GHWebhookPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    logger.warn(
      { eventKey: headerEvent, deliveryId, errors: parsed.error.flatten() },
      "Invalid GitHub webhook payload: schema validation failed"
    );
    return reply.status(400).send({ error: "invalid_payload" });
  }

  const action = parsed.data.action;
  const eventKey = action ? `${headerEvent}.${action}` : headerEvent;
  const pullRequest = parsed.data.pull_request;

  logWebhookReceived(eventKey, deliveryId, headerEvent, parsed.data);

  if (!shouldTriggerReview(eventKey) && !isOutcomeEvent(eventKey)) {
    storeEvent({ eventKey, payload: parsed.data, validated: true, processed: false });
    return reply.send({ ignored: true, event: eventKey });
  }

  if (isOutcomeEvent(eventKey)) {
    storeEvent({ eventKey, payload: parsed.data, validated: true, processed: true });
    return reply.send({ received: true, prId: pullRequest?.number, event: eventKey });
  }

  if (pullRequest?.draft) {
    storeEvent({ eventKey, payload: parsed.data, validated: true, processed: false });
    return reply.send({ ignored: true, event: eventKey, reason: "draft_pr" });
  }

  return handleReviewEvent(req, reply, parsed.data, eventKey, queueCtx, dbCtx, observabilityCtx);
}

async function handleReviewEvent(
  req: FastifyRequest,
  reply: FastifyReply,
  data: z.infer<typeof GHWebhookPayloadSchema>,
  eventKey: string,
  queueCtx: QueueContext,
  dbCtx: DatabaseContext,
  observabilityCtx: ObservabilityContext,
): Promise<void> {
  const deliveryId = (req.headers["x-github-delivery"] as string) || `${repoHash(data)}:${Date.now()}`;
  const wl = adaptGitHubWebhook(data, eventKey);

  logger.info(
    { eventKey, deliveryId, prId: wl.prId, repo: wl.repo, commitHash: wl.commitHash },
    "Enqueuing GitHub review job"
  );

  try {
    const result = await enqueueReviewFromWebhook(
      queueCtx.queue.review,
      dbCtx.redis,
      observabilityCtx.eventBuffer,
      wl,
      deliveryId
    );
    logger.info({ eventKey, deliveryId, result }, "GitHub review job enqueued");
    return reply.send(result);
  } catch (error) {
    logger.error(
      { eventKey, deliveryId, prId: wl.prId, error: (error as Error).message },
      "Failed to enqueue review job"
    );
    return reply.status(503).send({ error: "queue_unavailable" });
  }
}
