import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";

import type { DatabaseContext } from "@/contexts/database-context";
import type { ObservabilityContext } from "@/contexts/observability-context";
import type { QueueContext } from "@/contexts/queue-context";
import { registerBitbucketWebhook } from "@/routes/bitbucket";
import { registerGitHubWebhook } from "@/routes/github";
import type { WebhookRouteRegistrar } from "@/webhooks/types";

const routeRegistrars: WebhookRouteRegistrar[] = [registerBitbucketWebhook, registerGitHubWebhook];

export async function webhookRoutes(
  app: FastifyInstance,
  dbCtx: DatabaseContext,
  queueCtx: QueueContext,
  observabilityCtx: ObservabilityContext
) {
  await app.register(rateLimit, {
    max: 30,
    timeWindow: "1 minute",
    keyGenerator: (req) => req.ip,
    errorResponseBuilder: () => ({ error: "rate_limit_exceeded" }),
  });

  await Promise.all(
    routeRegistrars.map((register) => register(app, dbCtx, queueCtx, observabilityCtx))
  );
}
