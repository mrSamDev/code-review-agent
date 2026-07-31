import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { authorProfiles, authors, findings } from "@/memory/schema";

export interface AuthorProfile {
  authorId: string;
  sampleSize: number;
  preferences: Record<string, unknown>;
  recurringPatterns: unknown;
  strengths: unknown;
  feedbackSignature: unknown;
}

export async function getAuthorProfile(db: Db, authorId: string): Promise<AuthorProfile | null> {
  const result = await db
    .select()
    .from(authorProfiles)
    .where(eq(authorProfiles.authorId, authorId))
    .limit(1);

  if (result.length === 0) return null;

  const row = result[0];
  const sampleSize = row.sampleSize ?? 0;
  if (sampleSize < 10) return null;

  return {
    authorId: row.authorId,
    sampleSize,
    preferences: (row.preferences as unknown as Record<string, unknown>) ?? {},
    recurringPatterns: row.recurringPatterns ?? [],
    strengths: row.strengths ?? [],
    feedbackSignature: row.feedbackSignature ?? {},
  };
}

export async function insertAuthorProfile(
  db: Db,
  authorId: string,
  profile: Omit<AuthorProfile, "authorId">
): Promise<void> {
  await db.insert(authorProfiles).values({
    authorId,
    preferences: profile.preferences as Record<string, unknown>,
    recurringPatterns: profile.recurringPatterns as unknown as Record<string, unknown>,
    strengths: profile.strengths as unknown as Record<string, unknown>,
    feedbackSignature: profile.feedbackSignature as unknown as Record<string, unknown>,
    sampleSize: profile.sampleSize ?? 1,
  });
}

export async function updateAuthorProfile(
  db: Db,
  authorId: string,
  profile: Omit<AuthorProfile, "authorId">
): Promise<void> {
  await db
    .update(authorProfiles)
    .set({
      preferences: profile.preferences as Record<string, unknown>,
      recurringPatterns: profile.recurringPatterns as unknown as Record<string, unknown>,
      strengths: profile.strengths as unknown as Record<string, unknown>,
      feedbackSignature: profile.feedbackSignature as unknown as Record<string, unknown>,
      sampleSize: sql`${authorProfiles.sampleSize} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(authorProfiles.authorId, authorId));
}

export async function storeProfileViolations(
  db: Db,
  authorId: string,
  violations: string[]
): Promise<void> {
  const existing = await db
    .select()
    .from(authorProfiles)
    .where(eq(authorProfiles.authorId, authorId))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(authorProfiles)
      .set({
        forbiddenVocabViolations: violations,
        updatedAt: new Date(),
      })
      .where(eq(authorProfiles.authorId, authorId));
  }
}

export async function getAuthorsWithFindingCounts(
  db: Db,
  minFindings: number
): Promise<Array<{ authorId: string; findingCount: number }>> {
  const rows = await db
    .select({
      authorId: authors.id,
      findingCount: sql<number>`cast(count(${findings.id}) as int)`,
    })
    .from(authors)
    .leftJoin(findings, eq(authors.id, findings.authorId))
    .where(sql`${authors.isBot} = false AND ${authors.profilingDisabled} = false`)
    .groupBy(authors.id)
    .having(sql`count(${findings.id}) >= ${minFindings}`);

  return rows.map((row) => ({
    authorId: row.authorId,
    findingCount: row.findingCount ?? 0,
  }));
}
