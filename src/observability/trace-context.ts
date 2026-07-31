import { AsyncLocalStorage } from "node:async_hooks";
import type { EventBuffer } from "@/observability/event-buffer";

export interface TraceContext {
  traceId: string;
  reviewId: string;
  workerId: string;
  attemptNumber: number;
  eventBuffer?: EventBuffer;
}

export const traceAls = new AsyncLocalStorage<TraceContext>();

export function getTraceContext(): TraceContext | undefined {
  return traceAls.getStore();
}
