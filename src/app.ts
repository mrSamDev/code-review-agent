import Fastify from "fastify";

import type { Config } from "@/config";
import type { DatabaseContext } from "@/contexts/database-context";
import type { LLMContext } from "@/contexts/llm-context";
import type { ObservabilityContext } from "@/contexts/observability-context";
import type { QueueContext } from "@/contexts/queue-context";
import { getLogger } from "@/observability/logger";
import { getMetrics } from "@/observability/metrics";
import { runHealthChecks } from "@/routes/health";
import { registerRawBodyCapture } from "@/webhooks/raw-body";
import { webhookRoutes } from "@/webhooks/router";

const logger = getLogger();

export interface AppDeps {
  config: Config;
  dbCtx: DatabaseContext;
  queueCtx: QueueContext;
  llmCtx: LLMContext;
  observabilityCtx: ObservabilityContext;
}

export async function createApp(deps: AppDeps) {
  const { config, dbCtx, queueCtx, llmCtx, observabilityCtx } = deps;

  const loggerOpts: Record<string, unknown> = {
    level: config.LOG_LEVEL,
  };

  if (process.env.NODE_ENV === "development" || process.env.LOG_PRETTY === "true") {
    loggerOpts.transport = {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "HH:MM:ss.l",
        ignore: "pid,hostname",
        errorLikeObjectKeys: ["err", "error"],
        messageFormat: "{msg}",
      },
    };
  }

  const app = Fastify({
    logger: loggerOpts,
    bodyLimit: deps.config.MAX_DIFF_SIZE_BYTES,
  });

  app.setErrorHandler((error, request, reply) => {
    const err = error instanceof Error ? error : new Error(String(error));
    request.log.error(err);
    const statusCode =
      typeof err === "object" && err !== null && "statusCode" in err
        ? (err as { statusCode: number }).statusCode
        : 500;
    reply.status(statusCode).send({
      error: statusCode >= 500 ? "internal_error" : err.message,
      requestId: request.id,
    });
  });

  app.get("/health", async () => {
    return {
      status: "ok",
      timestamp: new Date().toISOString(),
    };
  });

  app.get("/ready", async (request, reply) => {
    const isDeep = (request.query as Record<string, string>).depth === "deep";
    const checks = await runHealthChecks(dbCtx, queueCtx, llmCtx, isDeep);
    const allHealthy = Object.values(checks).every((v) => v);
    const status = allHealthy ? "ready" : "not_ready";
    return reply.code(allHealthy ? 200 : 503).send({ status, ...checks });
  });

  app.get("/metrics", async (_request, reply) => {
    const metrics = await getMetrics();
    return reply.type("text/plain; version=0.0.4+prometheus").code(200).send(metrics);
  });

  await registerRawBodyCapture(app);

  app.addHook("onRequest", async (request, _reply) => {
    request.log.info({ method: request.method, url: request.url }, "Request received");
  });

  await app.register((instance) => webhookRoutes(instance, dbCtx, queueCtx, observabilityCtx));

  app.addHook("onReady", () => {
    const routes = app.printRoutes();
    logger.info(`Registered routes:\n${routes}`);
  });

  return app;
}
