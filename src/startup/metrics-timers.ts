import type { Pool } from "pg";
import type { Logger } from "pino";
import type { LLMContext } from "@/contexts/llm-context";
import { dbPoolConnections, dbPoolWaiting } from "@/observability/metrics";

export function startMetricsTimers(
  logger: Logger,
  httpPool: Pool,
  workerPool: Pool,
  llmCtx: LLMContext
): Array<ReturnType<typeof setInterval>> {
  const timers: Array<ReturnType<typeof setInterval>> = [];

  const poolMetricsTimer = setInterval(async () => {
    try {
      dbPoolConnections.set({ pool: "http" }, httpPool.totalCount);
      dbPoolConnections.set({ pool: "worker" }, workerPool.totalCount);
      dbPoolWaiting.set({ pool: "http" }, httpPool.waitingCount);
      dbPoolWaiting.set({ pool: "worker" }, workerPool.waitingCount);
    } catch (err) {
      logger.warn({ err }, "Failed to update pool metrics");
    }
  }, 15_000);
  poolMetricsTimer.unref();
  timers.push(poolMetricsTimer);

  const semaphoreMetricsTimer = setInterval(async () => {
    try {
      await llmCtx.semaphore.exportMetrics();
    } catch (err) {
      logger.warn({ err }, "Failed to export semaphore metrics");
    }
  }, 15_000);
  semaphoreMetricsTimer.unref();
  timers.push(semaphoreMetricsTimer);

  return timers;
}
