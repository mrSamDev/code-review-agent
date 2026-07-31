import { createHash } from "node:crypto";
import type { LLMProvider, LLMResponse } from "@/lib/llm/types";
import type { PlatformClient, ReviewComment } from "@/platform/types";

export function createMockLLMProvider(
  responses?: Map<string, LLMResponse>,
  defaultComments: ReviewComment[] = [
    {
      filePath: "src/app.ts",
      lineNumber: 3,
      severity: "suggestion",
      confidence: "high",
      patternType: "async-await",
      evidence: "Uses .then() instead of await",
      comment: "Prefer await over .then() for readability",
    },
  ]
): LLMProvider {
  return {
    async chat(messages, cfg) {
      const prompt = messages.map((m) => m.content).join("\n");
      const key = prompt.slice(0, 200);
      if (responses?.has(key)) {
        return responses.get(key)!;
      }

      if (cfg?.tools && cfg.tools.length > 0) {
        return {
          content: "",
          model: "mock-llm",
          tool_calls: [
            {
              id: "call_1",
              name: "submit_findings",
              arguments: { findings: defaultComments },
            },
          ],
          usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
        };
      }

      return {
        content: JSON.stringify(defaultComments),
        model: "mock-llm",
        usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
      };
    },
    async healthCheck() {
      return true;
    },
    name() {
      return "mock-llm";
    },
    supportsTools() {
      return true;
    },
  };
}

export function createMockPlatformClient(diffResponse = sampleDiff): PlatformClient {
  const calls: Array<{ method: string; args: unknown[] }> = [];

  const client: PlatformClient = {
    searchCodeAtCommit: async (): Promise<import("@/platform/types").CodeSearchResult[]> => {
      calls.push({ method: "searchCodeAtCommit", args: [] });
      return [];
    },
    async fetchDiff(diffHref: string): Promise<string> {
      calls.push({ method: "fetchDiff", args: [diffHref] });
      return diffResponse;
    },
    async fetchFileAtCommit(repo: string, path: string, commitHash: string): Promise<string> {
      calls.push({ method: "fetchFileAtCommit", args: [repo, path, commitHash] });
      return `// mock content for ${path}`;
    },
    async getPRDetails(repo: string, prId: number): Promise<unknown> {
      calls.push({ method: "getPRDetails", args: [repo, prId] });
      return { id: prId };
    },
    async createInlineComment(
      repo: string,
      prId: number,
      target: { path: string; line: number; commitSha?: string; side?: "LEFT" | "RIGHT" },
      content: string
    ): Promise<unknown> {
      calls.push({ method: "createInlineComment", args: [repo, prId, target, content] });
      return { id: Math.floor(Math.random() * 1_000_000) };
    },
    async createComment(repo: string, prId: number, content: string): Promise<unknown> {
      calls.push({ method: "createComment", args: [repo, prId, content] });
      return { id: Math.floor(Math.random() * 1_000_000) };
    },
    async listComments(
      repo: string,
      prId: number
    ): Promise<
      Array<{
        id: number | string;
        content?: { raw?: string };
        inline?: { path?: string; to?: number };
      }>
    > {
      calls.push({ method: "listComments", args: [repo, prId] });
      return [];
    },
    async assignPR(repo: string, prId: number, accountId: string): Promise<unknown> {
      calls.push({ method: "assignPR", args: [repo, prId, accountId] });
      return {};
    },
    async updatePRStatus(
      repo: string,
      commitHash: string,
      options: {
        state: "SUCCESSFUL" | "FAILED" | "INPROGRESS";
        key: string;
        name: string;
        description: string;
        prId: number;
      }
    ): Promise<unknown> {
      calls.push({ method: "updatePRStatus", args: [repo, commitHash, options] });
      return {};
    },
  };

  return Object.assign(client, { calls });
}

export const sampleDiff = `diff --git a/src/app.ts b/src/app.ts
index e69de29..d46e8f3 100644
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,5 +1,5 @@
 import express from "express";
 
-async function boot() {
+function boot() {
   const app = express();
   return app.listen(3000);
 }
@@ -10,3 +10,5 @@ async function boot() {
   const port = process.env.PORT || 3000;
   app.listen(port);
 }
+
+const timeout = 30000;
`;

export const multiFileDiff = `diff --git a/src/utils.ts b/src/utils.ts
new file mode 100644
index 0000000..e69de29
--- /dev/null
+++ b/src/utils.ts
@@ -0,0 +1,3 @@
+export function add(a: number, b: number) {
+  return a + b;
+}
`;

export function makeMockDiff(filePath: string, addedLines: string[]): string {
  const raw = addedLines.map((l) => `+${l}`).join("\n");
  return `diff --git a/${filePath} b/${filePath}\n--- a/${filePath}\n+++ b/${filePath}\n@@ -1,1 +1,${addedLines.length + 1} @@\n${raw}\n`;
}

export async function seedFindings(
  pool: import("pg").Pool,
  repo: string,
  count: number
): Promise<void> {
  for (let i = 0; i < count; i++) {
    const message = `Finding ${i}`;
    const hash = createHash("sha256").update(message).digest("hex");
    await pool.query(
      `INSERT INTO findings (repo, pr_id, commit_sha, file_path, line_range_start, line_range_end, category, severity, message, message_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        repo,
        `pr-${i}`,
        `sha-${i}`,
        `src/file-${i}.ts`,
        i + 1,
        i + 1,
        "bug",
        "warning",
        message,
        hash,
      ]
    );
  }
}

export async function seedMemoryAtoms(
  pool: import("pg").Pool,
  repo: string,
  count: number
): Promise<void> {
  for (let i = 0; i < count; i++) {
    await pool.query(
      `INSERT INTO memory_atoms (repo, scope, scope_value, lesson, status, confidence)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [repo, "file", `src/file-${i}.ts`, `Avoid pattern ${i}`, "active", 80]
    );
  }
}
