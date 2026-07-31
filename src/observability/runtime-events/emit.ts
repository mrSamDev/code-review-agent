import { getGlobalBuffer } from "@/observability/event-buffer";
import { getLogger } from "@/observability/logger";
import { eventEmissionTotal } from "@/observability/metrics";
import { getTraceContext } from "@/observability/trace-context";
import type { EmitEventInput, RuntimeEvent } from "./types.ts";

const logger = getLogger();

function buildMetadata(input: EmitEventInput): Record<string, unknown> {
  const base: Record<string, unknown> = {
    ...(input.metadata ?? {}),
  };

  if (input.stage) base.stage = input.stage;
  if (input.durationMs !== undefined) base.durationMs = input.durationMs;
  if (input.errorCategory !== undefined) base.errorCategory = input.errorCategory;

  return base;
}

function buildEvent(input: EmitEventInput, ctx: ReturnType<typeof getTraceContext>): RuntimeEvent {
  return {
    traceId: ctx?.traceId,
    reviewId: ctx?.reviewId,
    attemptNumber: ctx?.attemptNumber,
    timestamp: new Date(),
    eventType: input.type,
    metadata: buildMetadata(input),
    stage: input.stage ?? undefined,
    durationMs: input.durationMs ?? undefined,
    errorCategory: input.errorCategory ?? undefined,
    workerId: ctx?.workerId,
  };
}

export function emitEvent(input: EmitEventInput): void {
  const ctx = getTraceContext();
  const event = buildEvent(input, ctx);

  eventEmissionTotal.inc({ type: input.type });

  const traceCtx = getTraceContext();
  const eventBuffer = traceCtx?.eventBuffer;
  if (eventBuffer) {
    eventBuffer.emit(event as unknown as Record<string, unknown>);
    return;
  }

  try {
    getGlobalBuffer().emit(event as unknown as Record<string, unknown>);
  } catch {
    logger.warn({ eventType: input.type }, "No event buffer available. Event dropped");
  }
}
