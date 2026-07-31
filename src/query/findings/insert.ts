import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { findingOutcomes, findings } from "@/memory/schema";

export interface FindingInput {
  repo: string;
  prId: string;
  commitSha: string;
  filePath: string;
  lineRangeStart?: number | null;
  lineRangeEnd?: number | null;
  category: string;
  severity: string;
  message: string;
  messageHash: string;
  bitbucketCommentId?: string | null;
  authorId?: string | number | null;
  memoryStrategy?: string | null;
  messageEmbedding?: number[] | null;
  embeddingModel?: string | null;
}

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function selectFindingByUniqueKey(
  db: Db | Tx,
  input: FindingInput
): Promise<typeof findings.$inferSelect | null> {
  const startPredicate =
    input.lineRangeStart == null
      ? isNull(findings.lineRangeStart)
      : eq(findings.lineRangeStart, input.lineRangeStart);
  const endPredicate =
    input.lineRangeEnd == null
      ? isNull(findings.lineRangeEnd)
      : eq(findings.lineRangeEnd, input.lineRangeEnd);

  const rows = await db
    .select()
    .from(findings)
    .where(
      and(
        eq(findings.repo, input.repo),
        eq(findings.prId, input.prId),
        eq(findings.commitSha, input.commitSha),
        eq(findings.filePath, input.filePath),
        startPredicate,
        endPredicate,
        eq(findings.message, input.message)
      )
    )
    .limit(1);

  return rows[0] ?? null;
}

export async function insertFinding(
  db: Db,
  input: FindingInput
): Promise<typeof findings.$inferSelect> {
  const result = await db
    .insert(findings)
    .values({ ...input, authorId: input.authorId != null ? String(input.authorId) : null, status: "pending" } as typeof findings.$inferInsert)
    .returning();
  return result[0];
}

export async function insertFindings(
  db: Db,
  inputs: FindingInput[]
): Promise<(typeof findings.$inferSelect)[]> {
  if (inputs.length === 0) return [];

  return db.transaction(async (tx) => {
    const stored: Array<typeof findings.$inferSelect> = [];

    for (const input of inputs) {
      const rows = await tx
        .insert(findings)
        .values({ ...input, authorId: input.authorId != null ? String(input.authorId) : null, status: "pending" } as typeof findings.$inferInsert)
        .onConflictDoNothing()
        .returning();

      if (rows[0]) {
        stored.push(rows[0]);
        continue;
      }

      const existing = await selectFindingByUniqueKey(tx, input);
      if (!existing) {
        throw new Error(`Failed to insert or load finding for ${input.filePath}`);
      }
      stored.push(existing);
    }

    await tx
      .insert(findingOutcomes)
      .values(stored.map((f) => ({ findingId: f.id, status: "pending" as const })))
      .onConflictDoNothing();

    return stored;
  });
}
