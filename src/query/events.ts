import type { Db } from "@/db/client";
import { runtimeEvents } from "@/memory/schema";

export async function insertRuntimeEvents(
  db: Db,
  events: Array<Record<string, unknown>>
): Promise<void> {
  if (events.length === 0) return;
  await db.insert(runtimeEvents).values(events as (typeof runtimeEvents.$inferInsert)[]);
}
