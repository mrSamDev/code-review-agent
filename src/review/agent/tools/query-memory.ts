import { z } from "zod";
import { TokenBudget } from "@/memory/budget";
import { runRetrievalPipeline } from "@/memory/retrieval/pipeline";
import { fetchRetrievalCandidates } from "@/memory/retrieval/tiers/index";
import { embedText } from "@/memory/semantic/embeddings";
import { createChildLogger } from "@/observability/logger";
import type { Tool } from "@/review/agent/types";

const logger = createChildLogger({ component: "agent-tool" });

export const queryMemoryTool: Tool = {
  name: "query_memory",
  description:
    "Search past review findings for patterns related to a topic. " +
    "Use when you suspect a recurring issue or need historical context. " +
    "Max 2 calls per review.",
  parameters: z.object({
    query: z.string().min(1).max(200).describe("Search query (max 200 chars)"),
  }),

  async execute(args, ctx) {
    const { query } = args as { query: string };

    try {
      const embedding = await embedText(ctx.db, query);
      const embeddingStr = embedding.join(",");

      const candidates = await fetchRetrievalCandidates(ctx.db, {
        repo: ctx.repo,
        queryPaths: [ctx.chunk.filePath],
        queryEmbedding: embeddingStr,
        limit: 20,
        authorId: null,
      });

      const pipeline = await runRetrievalPipeline(ctx.db, ctx.redis, candidates, {
        repo: ctx.repo,
        queryPaths: [ctx.chunk.filePath],
        enableReranking: true,
        enableClustering: true,
        enableDedupe: true,
      });

      const budget = new TokenBudget(2000);
      budget.add("memory", pipeline.contextText, 100);
      const capped = budget.render();

      return capped || "No relevant past findings found.";
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({ repo: ctx.repo, query, err: message }, "query_memory failed");
      return `Error: memory query failed. ${message}`;
    }
  },
};
