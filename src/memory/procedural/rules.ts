import type { Db } from "@/db/client";
import { TokenBudget } from "@/memory/budget";
import type { repoRules } from "@/memory/schema";
import { getLogger } from "@/observability/logger";
import * as rulesQuery from "@/query/rules";
import type { CreateRuleInput, RuleType } from "@/query/rules-shared";

const logger = getLogger();

export type { RuleType, CreateRuleInput } from "@/query/rules-shared";
export { hashPayload, validatePayload } from "@/query/rules-shared";


export async function createRule(db: Db, input: CreateRuleInput) {
  return rulesQuery.insertRule(db, input);
}

export async function getActiveRules(db: Db, repo: string) {
  return rulesQuery.getActiveRules(db, repo);
}

export async function deactivateRule(
  db: Db,
  ruleId: string,
  deactivatedBy: string
): Promise<boolean> {
  return rulesQuery.deactivateRule(db, ruleId, deactivatedBy);
}


export const RULE_TOKEN_CAP = 500;

export const RULE_RANK_MAP: Record<RuleType, number> = {
  ignore: 1000,
  emphasize: 900,
  style: 800,
  scope: 700,
};

export interface RenderedRules {
  text: string;
  includedCount: number;
  droppedCount: number;
  includedTokens: number;
}

export function renderRules(rules: (typeof repoRules.$inferSelect)[]): RenderedRules {
  if (rules.length === 0) {
    return { text: "", includedCount: 0, droppedCount: 0, includedTokens: 0 };
  }

  const budget = new TokenBudget(RULE_TOKEN_CAP);

  const sorted = [...rules].sort((a, b) => {
    const typeCmp = a.ruleType.localeCompare(b.ruleType);
    if (typeCmp !== 0) return typeCmp;
    return (a.glob ?? "").localeCompare(b.glob ?? "");
  });

  for (const rule of sorted) {
    const text = formatRule(rule);
    const rank = RULE_RANK_MAP[rule.ruleType as RuleType] ?? 500;
    budget.add(`${rule.ruleType}-${rule.glob ?? rule.id.slice(0, 8)}`, text, rank);
  }

  const rendered = budget.render();
  const rejected = budget.getRejectedItems();
  const includedCount = budget.getIncludedTags().length;
  const includedTokens = budget.getIncludedTokenCount();
  budget.destroy();

  if (rejected.length > 0) {
    logger.warn(
      { dropped: rejected.length, cap: RULE_TOKEN_CAP, tags: rejected.map((r) => r.tag) },
      "Rules dropped exceeding token cap"
    );
  }

  return {
    text: rendered ? `Repository Rules:\n${rendered}` : "",
    includedCount,
    droppedCount: rejected.length,
    includedTokens,
  };
}

export function formatRule(rule: typeof repoRules.$inferSelect): string {
  const p = rule.payload as Record<string, unknown>;

  switch (rule.ruleType) {
    case "ignore":
      return `- [ignore] Skip files matching "${p.glob}"${p.reason ? `. ${p.reason}` : ""}`;
    case "emphasize":
      return `- [emphasize] In "${p.glob}", emphasize "${p.pattern}"${p.reason ? `. ${p.reason}` : ""}`;
    case "style":
      return `- [style] ${p.convention}: ${p.description}`;
    case "scope":
      return `- [scope] For "${p.pathPrefix}", review depth: ${p.reviewDepth}`;
    default:
      return `- [${rule.ruleType}] ${JSON.stringify(p)}`;
  }
}
