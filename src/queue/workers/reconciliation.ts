import type { Db } from "@/db/client";
import { createChildLogger } from "@/observability/logger";
import * as findingsQuery from "@/query/findings";

const logger = createChildLogger({ component: "reconciliation" });

export async function reconcileOrphanedFindings(db: Db): Promise<number> {
  const stuck = await findingsQuery.selectStuckPendingFindings(db, 5);

  let marked = 0;
  for (const finding of stuck) {
    logger.warn({ findingId: finding.id }, "Orphaned finding — marking as failed");
    await findingsQuery.updateFindingStatus(db, finding.id, "failed");
    marked++;
  }

  return marked;
}
