import type { BBEventKey, BBWebhookPayload } from "@/webhooks/types";

export interface StoredEvent {
  id: string;
  timestamp: Date;
  eventKey: BBEventKey | string;
  payload: BBWebhookPayload | Record<string, unknown>;
  validated: boolean;
  processed: boolean;
}

const MAX_EVENTS = 100;
const events: StoredEvent[] = [];

function redactPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(payload));
  if (clone.actor) clone.actor = "[REDACTED]";
  if (clone.pullrequest) {
    clone.pullrequest = { ...clone.pullrequest, title: "[REDACTED]", description: "[REDACTED]" };
  }
  if (clone.comment?.content?.raw) {
    clone.comment = { ...clone.comment, content: { raw: "[REDACTED]" } };
  }
  return clone;
}

export function storeEvent(event: Omit<StoredEvent, "id" | "timestamp">): StoredEvent {
  const stored: StoredEvent = {
    ...event,
    payload: redactPayload(event.payload as Record<string, unknown>),
    id: crypto.randomUUID(),
    timestamp: new Date(),
  };

  events.unshift(stored);

  if (events.length > MAX_EVENTS) {
    events.pop();
  }

  return stored;
}

export function getEvents(): StoredEvent[] {
  return [...events];
}

export function clearEvents(): void {
  events.length = 0;
}
