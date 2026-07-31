import { z } from "zod";
import { createChildLogger } from "@/observability/logger";
import type { Tool } from "@/review/agent/types";

const logger = createChildLogger({ component: "agent-tool" });

export const searchCodebaseTool: Tool = {
  name: "search_codebase",
  description:
    "Search the repository at the PR commit for a text pattern. " +
    "Returns matching file paths, line numbers, and line content. " +
    "Use to find function definitions, import sources, call sites, " +
    "or type usages across files. Max 3 calls per review.",
  parameters: z.object({
    pattern: z
      .string()
      .min(1)
      .max(100)
      .describe("Text pattern to search for (case-insensitive)"),
    glob: z
      .string()
      .optional()
      .describe("File extension filter, e.g. '.ts' or '.py'. Omit to search all files."),
    maxResults: z
      .number()
      .min(1)
      .max(50)
      .optional()
      .describe("Max results returned (default 10, max 50)"),
  }),

  async execute(args, ctx) {
    const { pattern, glob, maxResults } = args as {
      pattern: string;
      glob?: string;
      maxResults?: number;
    };

    logger.info({ pattern, glob }, "search_codebase called");

    try {
      const results = await ctx.platform.searchCodeAtCommit(
        ctx.repo,
        ctx.commitHash,
        pattern,
        glob,
        maxResults ?? 10
      );

      if (results.length === 0) return "No matches found.";

      const lines = results.map((r) => `${r.path}:${r.lineNumber}: ${r.line}`);
      return lines.join("\n");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({ repo: ctx.repo, pattern, err: message }, "search_codebase failed");
      return `Error: search failed. ${message}`;
    }
  },
};
