import { buildApp } from "@/di/module";
import { getLogger } from "@/observability/logger";
import { registerShutdown } from "@/shutdown";
import { attachErrorHandlers } from "@/startup/error-handlers";
import { runStartupHealthChecks } from "@/startup/health-check";
import { startMetricsTimers } from "@/startup/metrics-timers";
import { scheduleCronJobs } from "@/startup/schedule-jobs";

const logger = getLogger();

async function main(): Promise<void> {
  const runtime = await buildApp();
  const {
    app,
    config: cfg,
    dbCtx,
    httpPool,
    llmCtx,
    observabilityCtx,
    redis,
    workerPool,
    feedbackQueue,
    consolidationQueue,
  } = runtime;

  attachErrorHandlers(logger, httpPool, workerPool, redis);

  observabilityCtx.eventBuffer.start();
  logger.info("Contexts created");

  const shutdownTimers = startMetricsTimers(logger, httpPool, workerPool, llmCtx);

  logger.info("Running startup dependency check...");
  await runStartupHealthChecks(logger, dbCtx, redis, llmCtx);
  logger.info("Startup checks passed");

  await app.listen({ port: cfg.PORT, host: cfg.HOST });
  logger.info(`Server listening on http://${cfg.HOST}:${cfg.PORT}`);

  const workers = await runtime.startWorkers();

  registerShutdown({ app, observabilityCtx, shutdownTimers, workers, httpPool, workerPool, redis });

  await scheduleCronJobs(logger, feedbackQueue, consolidationQueue);
}

main().catch((err) => {
  logger.error(err);
  process.exit(1);
});

export { main };
