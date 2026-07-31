import { z } from "zod";
import { getActiveRules, renderRules } from "@/memory/procedural/rules";
import { createChildLogger } from "@/observability/logger";
import type { Tool } from "@/review/agent/types";
import {
  ASYNC_RULES,
  BACKEND_RULES,
  FALSE_POSITIVE_RULES,
  FRONTEND_RULES,
  FS_RULES,
  PARSE_RULES,
} from "@/review/prompts/rule-blocks";

const logger = createChildLogger({ component: "agent-tool" });

const UNIVERSAL_RULES = [
  BACKEND_RULES,
  FRONTEND_RULES,
  ASYNC_RULES,
  FS_RULES,
  PARSE_RULES,
  FALSE_POSITIVE_RULES,
].join("\n\n");

export const getRulesTool: Tool = {
  name: "get_rules",
  description: "Load repository-specific or universal security rules. Single call per review.",
  parameters: z.object({
    scope: z.enum(["repo", "universal"]).describe("Which rule set to return"),
  }),

  async execute(args, ctx) {
    const { scope } = args as { scope: string };

    if (scope === "universal") {
      return UNIVERSAL_RULES;
    }

    try {
      const rules = await getActiveRules(ctx.db, ctx.repo);
      const rendered = renderRules(rules);
      return rendered.text || "No repository rules configured.";
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({ repo: ctx.repo, scope, err: message }, "get_rules failed");
      return `Error: could not load rules. ${message}`;
    }
  },
};
