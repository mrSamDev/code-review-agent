import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { type CreateRuleInput, hashPayload, validatePayload } from "@/query/rules-shared";
import { repoRules } from "@/memory/schema";

export async function insertRule(db: Db, input: CreateRuleInput) {
  const validatedPayload = validatePayload(input.ruleType, input.payload);
  const payloadHash = hashPayload(validatedPayload);

  const result = await db
    .insert(repoRules)
    .values({
      repo: input.repo,
      ruleType: input.ruleType,
      payload: validatedPayload,
      payloadHash,
      glob: input.glob ?? null,
      active: true,
      createdBy: input.createdBy ?? null,
    } as typeof repoRules.$inferInsert)
    .returning();

  return result[0];
}

export async function getActiveRules(db: Db, repo: string) {
  return db
    .select()
    .from(repoRules)
    .where(and(eq(repoRules.repo, repo), eq(repoRules.active, true)))
    .orderBy(desc(repoRules.createdAt));
}

export async function deactivateRule(
  db: Db,
  ruleId: string,
  deactivatedBy: string
): Promise<boolean> {
  const existing = await db
    .select({ id: repoRules.id })
    .from(repoRules)
    .where(eq(repoRules.id, ruleId))
    .limit(1);

  if (existing.length === 0) {
    return false;
  }

  await db
    .update(repoRules)
    .set({
      active: false,
      deactivatedAt: new Date(),
      deactivatedBy,
    })
    .where(eq(repoRules.id, ruleId));

  return true;
}
