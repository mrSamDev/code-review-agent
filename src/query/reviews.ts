import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { reviewJobs } from "@/memory/schema";

export async function getReviewJobByRepoPr(
  db: Db,
  repo: string,
  prId: string
): Promise<Array<typeof reviewJobs.$inferSelect>> {
  return db
    .select()
    .from(reviewJobs)
    .where(and(eq(reviewJobs.repo, repo), eq(reviewJobs.prId, prId)))
    .limit(1);
}

export async function getReviewJobByRepoPrCommit(
  db: Db,
  repo: string,
  prId: string,
  commitSha: string
): Promise<Array<typeof reviewJobs.$inferSelect>> {
  return db
    .select()
    .from(reviewJobs)
    .where(
      and(eq(reviewJobs.repo, repo), eq(reviewJobs.prId, prId), eq(reviewJobs.commitSha, commitSha))
    )
    .limit(1);
}

export async function getReviewJobByPrId(db: Db, prId: string): Promise<Array<{ id: string }>> {
  return db
    .select({ id: reviewJobs.id })
    .from(reviewJobs)
    .where(eq(reviewJobs.prId, prId))
    .limit(1);
}

export async function insertReviewJob(
  db: Db,
  input: {
    repo: string;
    prId: string;
    commitSha: string;
    status: "queued" | "running" | "done" | "failed";
    memoryEnabled: boolean;
    startedAt: Date;
    traceId?: string | null;
  }
): Promise<typeof reviewJobs.$inferSelect> {
  const result = await db.insert(reviewJobs).values(input).returning();
  return result[0];
}

export async function updateReviewJob(
  db: Db,
  jobId: string,
  data: Partial<typeof reviewJobs.$inferInsert>
): Promise<void> {
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ status: reviewJobs.status })
      .from(reviewJobs)
      .where(eq(reviewJobs.id, jobId))
      .limit(1);

    if (!current) return; // silently ignore rows that vanished under us

    const terminal: ReadonlyArray<string> = ["done", "failed"];
    const incoming = data.status;
    if (incoming && terminal.includes(current.status) && ["queued", "running"].includes(incoming)) {
      throw new Error(
        `Invalid status transition: ${current.status} → ${incoming} for job ${jobId}`
      );
    }

    await tx.update(reviewJobs).set(data).where(eq(reviewJobs.id, jobId));
  });
}

export async function upsertReviewJob(
  db: Db,
  data: {
    repo: string;
    prId: string;
    commitSha: string;
    status: "queued" | "running" | "done" | "failed";
    traceId: string;
    startedAt?: Date;
    errorMessage?: string | null;
  }
): Promise<typeof reviewJobs.$inferSelect> {
  const [row] = await db
    .insert(reviewJobs)
    .values({
      repo: data.repo,
      prId: data.prId,
      commitSha: data.commitSha,
      status: data.status,
      traceId: data.traceId,
      startedAt: data.startedAt ?? null,
      errorMessage: data.errorMessage ?? null,
    })
    .onConflictDoUpdate({
      target: [reviewJobs.repo, reviewJobs.prId, reviewJobs.commitSha],
      set: {
        status: data.status,
        traceId: data.traceId,
        startedAt: data.startedAt ?? null,
        errorMessage: data.errorMessage ?? null,
        completedAt: null,
        findingsCount: 0,
      },
    })
    .returning();

  return row;
}
