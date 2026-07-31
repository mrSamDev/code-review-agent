import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { getComment } from "@/api/bitbucket/endpoints/comments";
import { createDb } from "@/db/client";
import { getLogger } from "@/observability/logger";
import { findingsByOutcome } from "@/observability/metrics";
import * as findingsReadQuery from "@/query/findings-read";
import * as outcomesQuery from "@/query/outcomes";

const logger = getLogger();

const NS_FEEDBACK_POLL_KEY1 = 1;
const NS_FEEDBACK_POLL_KEY2 = 0;

const TERMINAL_STATUSES = new Set(["resolved", "dismissed", "stale", "replied", "inconclusive"]);

export async function pollFeedback(pool: Pool): Promise<void> {
  const db = createDb(pool);
  const client = await pool.connect();
  const _dbClient = createDb({ ...pool, connect: () => client } as unknown as Parameters<
    typeof createDb
  >[0]);

  try {
    const lockResult = await db.execute(
      sql`SELECT pg_try_advisory_xact_lock(${NS_FEEDBACK_POLL_KEY1}, ${NS_FEEDBACK_POLL_KEY2}) as acquired`
    );
    const lockAcquired = lockResult.rows?.[0]?.acquired as boolean | undefined;

    if (!lockAcquired) {
      logger.warn("Feedback poll skipped - another instance holds the lock");
      return;
    }

    logger.info("Starting feedback polling (advisory lock acquired)...");

    await pollBatch(db, "1h", 1);
    await pollBatch(db, "24h", 24);
    await pollBatch(db, "7d", 168);

    logger.info("Feedback polling completed");
  } finally {
    client.release();
  }
}

interface FindingWithOutcome {
  id: string;
  repo: string;
  prId: string;
  filePath: string;
  category: string;
  severity: string;
  message: string;
  bitbucketCommentId: string | null;
  outcomeStatus: string | null;
  pollCount: number;
  memoryStrategy: string | null;
  createdAt: Date;
}

async function pollBatch(
  db: ReturnType<typeof createDb>,
  label: string,
  ageHours: number
): Promise<void> {
  const cutoffUpper = new Date(Date.now() - (ageHours - 1) * 60 * 60 * 1000);
  const cutoffLower = new Date(Date.now() - ageHours * 60 * 60 * 1000);

  logger.info({ label, ageHours, cutoffUpper, cutoffLower }, `Polling ${label} batch`);

  const results = await findingsReadQuery.selectFindingsInTimeWindow(
    db,
    cutoffLower,
    cutoffUpper,
    100
  );

  logger.info({ count: results.length }, `Found ${results.length} findings in ${label} batch`);

  if (results.length === 0) return;

  const activeFindings = results.filter(
    (f) => !f.outcomeStatus || !TERMINAL_STATUSES.has(f.outcomeStatus)
  );
  const terminalFindings = results.filter(
    (f) => f.outcomeStatus && TERMINAL_STATUSES.has(f.outcomeStatus)
  );

  if (terminalFindings.length > 0) {
    logger.debug(
      { count: terminalFindings.length },
      `Skipping ${terminalFindings.length} terminal findings in ${label} batch`
    );
  }

  const allIds = results.map((f) => f.id);
  await outcomesQuery.incrementPollCounts(db, allIds);

  for (const finding of activeFindings) {
    try {
      await processFinding(
        db,
        {
          ...finding,
          pollCount: finding.pollCount || 0,
        },
        ageHours
      );
    } catch (error) {
      logger.error({ findingId: finding.id, error }, "Failed to process finding");
    }
  }
}

async function processFinding(
  db: ReturnType<typeof createDb>,
  finding: FindingWithOutcome,
  ageHours: number
): Promise<void> {
  const signal = await detectSignal(finding);

  if (signal) {
    await outcomesQuery.updateOutcomeStatus(db, finding.id, signal);
    findingsByOutcome.inc({ strategy: finding.memoryStrategy ?? "none", outcome: signal });
    logger.info({ findingId: finding.id, signal }, "Finding outcome updated via signal");
  } else if (ageHours >= 168) {
    await outcomesQuery.updateOutcomeStatus(db, finding.id, "inconclusive");
    findingsByOutcome.inc({ strategy: finding.memoryStrategy ?? "none", outcome: "inconclusive" });
    logger.info({ findingId: finding.id }, "Finding marked inconclusive (7 days no signal)");
  }
}

async function detectSignal(
  finding: FindingWithOutcome
): Promise<"resolved" | "dismissed" | "replied" | null> {
  if (!finding.bitbucketCommentId) {
    return null;
  }

  try {
    const data = await getComment(finding.repo, Number(finding.prId), finding.bitbucketCommentId);

    if (data === undefined) {
      // 404 or not found → treated as dismissed
      return "dismissed";
    }

    if (data.resolved) {
      return "resolved";
    }

    if (Array.isArray(data.replies) && data.replies.length > 0) {
      return "replied";
    }

    if (data.deleted) {
      return "dismissed";
    }

    return null;
  } catch (error) {
    logger.warn(
      { findingId: finding.id, error: error instanceof Error ? error.message : String(error) },
      "Failed to check Bitbucket comment"
    );
    return null;
  }
}
