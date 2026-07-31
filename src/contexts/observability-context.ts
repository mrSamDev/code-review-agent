import type { Pool } from "pg";
import type { Logger } from "pino";
import { EventBuffer } from "@/observability/event-buffer";
import { createChildLogger } from "@/observability/logger";

export interface ObservabilityContext {
  logger: Logger;
  eventBuffer: EventBuffer;
}

export function createObservabilityContext(workerPool: Pool): ObservabilityContext {
  const childLogger = createChildLogger({ component: "app" });
  const eventBuffer = new EventBuffer(workerPool);

  return {
    logger: childLogger,
    eventBuffer,
  };
}
