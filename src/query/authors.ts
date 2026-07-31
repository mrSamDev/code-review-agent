import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { authorProfiles, authors } from "@/memory/schema";

export interface AuthorRecord {
  id: string;
  bitbucketUsername: string;
  displayName: string | null;
  isBot: boolean;
  firstSeenAt: Date;
  lastActiveAt: Date;
  totalPrs: number;
  profilingDisabled: boolean;
}

export async function getAuthorByUsername(
  db: Db,
  bitbucketUsername: string
): Promise<AuthorRecord | null> {
  const result = await db
    .select()
    .from(authors)
    .where(eq(authors.bitbucketUsername, bitbucketUsername))
    .limit(1);

  if (result.length === 0) return null;

  const row = result[0];
  return {
    id: row.id,
    bitbucketUsername: row.bitbucketUsername,
    displayName: row.displayName,
    isBot: row.isBot || false,
    firstSeenAt: row.firstSeenAt,
    lastActiveAt: row.lastActiveAt,
    totalPrs: row.totalPrs || 0,
    profilingDisabled: row.profilingDisabled || false,
  };
}

export async function insertAuthor(
  db: Db,
  input: {
    bitbucketUsername: string;
    displayName?: string | null;
    isBot: boolean;
  }
): Promise<AuthorRecord> {
  const result = await db
    .insert(authors)
    .values({
      bitbucketUsername: input.bitbucketUsername,
      displayName: input.displayName ?? null,
      isBot: input.isBot,
      totalPrs: 1,
    })
    .returning();

  const row = result[0];
  return {
    id: row.id,
    bitbucketUsername: row.bitbucketUsername,
    displayName: row.displayName,
    isBot: row.isBot || false,
    firstSeenAt: row.firstSeenAt,
    lastActiveAt: row.lastActiveAt,
    totalPrs: row.totalPrs || 1,
    profilingDisabled: row.profilingDisabled || false,
  };
}

export async function updateAuthorActivity(
  db: Db,
  authorId: string,
  updates: {
    lastActiveAt: Date;
    totalPrs: number;
    displayName?: string | null;
  }
): Promise<void> {
  await db
    .update(authors)
    .set({
      lastActiveAt: updates.lastActiveAt,
      totalPrs: updates.totalPrs,
      displayName: updates.displayName ?? undefined,
    })
    .where(eq(authors.id, authorId));
}

export async function getAuthorById(db: Db, authorId: string): Promise<AuthorRecord | null> {
  const result = await db.select().from(authors).where(eq(authors.id, authorId)).limit(1);

  if (result.length === 0) return null;

  const row = result[0];
  return {
    id: row.id,
    bitbucketUsername: row.bitbucketUsername,
    displayName: row.displayName,
    isBot: row.isBot || false,
    firstSeenAt: row.firstSeenAt,
    lastActiveAt: row.lastActiveAt,
    totalPrs: row.totalPrs || 0,
    profilingDisabled: row.profilingDisabled || false,
  };
}

export async function countAuthors(db: Db): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(authors);
  return Number(row?.count ?? 0);
}

export async function countProfiles(db: Db): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(authorProfiles);
  return Number(row?.count ?? 0);
}

export async function selectHumanAuthors(db: Db): Promise<Array<{ id: string }>> {
  return db.select({ id: authors.id }).from(authors).where(sql`${authors.isBot} = false`);
}
