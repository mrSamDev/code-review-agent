import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { get_encoding } from "tiktoken";
import type { DiffChunk } from "../../src/review/diff-types";
import { buildPrompt as buildCompressed } from "../../src/review/prompts/builder.ts";
import { buildPrompt as buildXml } from "../../src/review/prompts/prompt-builder-xml.ts";

function countTokens(text: string): number {
  const enc = get_encoding("cl100k_base");
  try {
    return enc.encode(text).length;
  } catch {
    return Math.ceil(text.length / 4);
  } finally {
    enc.free();
  }
}

function makeChunk(raw: string, overrides?: Partial<DiffChunk>): DiffChunk {
  return {
    filePath: "xai.ts",
    fileType: "ts",
    isNew: false,
    isDeleted: false,
    hunks: [],
    raw,
    ...overrides,
  };
}

interface GroundTruthIssue {
  lineNumber: number;
  patternType: string;
  evidence: string;
}

const GROUND_TRUTH: GroundTruthIssue[] = [
  { lineNumber: 5, patternType: "hardcoded_secret", evidence: "API_KEY" },
  { lineNumber: 6, patternType: "type_safety_violation", evidence: "any" },
  { lineNumber: 8, patternType: "sql_injection", evidence: "email" },
  { lineNumber: 9, patternType: "unsafe_eval", evidence: "eval" },
  { lineNumber: 13, patternType: "unsafe_json_parse", evidence: "JSON.parse" },
  { lineNumber: 14, patternType: "path_traversal", evidence: "readFileSync" },
  { lineNumber: 18, patternType: "unhandled_promise_rejection", evidence: "fetch" },
];

interface ReviewComment {
  filePath: string;
  lineNumber: number;
  severity: string;
  confidence: string;
  patternType: string;
  evidence: string;
  comment: string;
}

interface PromptScore {
  version: string;
  tokenCount: number;
  promptLength: number;
  estimatedCostUsd: number;
  responseMs?: number;
  comments: ReviewComment[];
  jsonValid: boolean;
  issuesFound: number;
  falsePositives: number;
  recall: number;
  precision: number;
}

function scoreResponse(
  version: string,
  tokenCount: number,
  promptLength: number,
  estimatedCostUsd: number,
  rawResponse: string,
  responseMs?: number
): PromptScore {
  const cleaned = rawResponse
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  let comments: ReviewComment[] = [];
  let jsonValid = false;

  if (cleaned) {
    try {
      comments = JSON.parse(cleaned);
      jsonValid = Array.isArray(comments);
    } catch {
      jsonValid = false;
    }
  }

  const issuesFound = GROUND_TRUTH.filter((gt) =>
    comments.some(
      (c) =>
        c.lineNumber === gt.lineNumber &&
        c.patternType.toLowerCase() === gt.patternType.toLowerCase()
    )
  ).length;

  const falsePositives = comments.filter(
    (c) =>
      !GROUND_TRUTH.some(
        (gt) =>
          c.lineNumber === gt.lineNumber &&
          c.patternType.toLowerCase() === gt.patternType.toLowerCase()
      )
  ).length;

  const recall = issuesFound / GROUND_TRUTH.length;
  const precision = comments.length > 0 ? issuesFound / comments.length : 0;

  return {
    version,
    tokenCount,
    promptLength,
    estimatedCostUsd,
    responseMs,
    comments,
    jsonValid,
    issuesFound,
    falsePositives,
    recall,
    precision,
  };
}

async function callLlm(prompt: string): Promise<string> {
  const xaiKey = process.env.XAI_API_KEY;
  if (xaiKey) {
    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${xaiKey}`,
      },
      body: JSON.stringify({
        model: "grok-3-beta",
        messages: [{ role: "user", content: prompt }],
        max_tokens: 4000,
      }),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      throw new Error(`xAI error ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? "";
  }

  const ollamaUrl = process.env.OLLAMA_URL || "http://localhost:11434";
  const res = await fetch(`${ollamaUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.OLLAMA_MODEL || "qwen2.5:latest",
      messages: [{ role: "user", content: prompt }],
      stream: false,
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    throw new Error(`Ollama error ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as { message?: { content?: string } };
  return data.message?.content ?? "";
}

const xaiPath = path.join(process.cwd(), "xai.ts");
const xaiRaw = fs.readFileSync(xaiPath, "utf-8");

describe("prompt efficiency benchmark", () => {
  it("measures token and cost efficiency of both builders", () => {
    const chunk = makeChunk(xaiRaw);

    const compressed = buildCompressed(chunk);
    const xmlPrompt = buildXml(chunk);
    const xmlTokens = countTokens(xmlPrompt);

    assert.ok(compressed.metrics.tokenCount < xmlTokens);
    assert.ok(compressed.metrics.tokenCount < 3500);

    console.log("\n--- PROMPT EFFICIENCY BENCHMARK ---");
    console.log(`Compressed: ${compressed.metrics.tokenCount} tokens`);
    console.log(
      `XML:        ${xmlTokens} tokens | $${Math.round((xmlTokens / 1_000_000) * 0.5 * 10_000) / 10_000}`
    );
    console.log(
      `Token delta: ${xmlTokens - compressed.metrics.tokenCount} (${Math.round(((xmlTokens - compressed.metrics.tokenCount) / xmlTokens) * 100)}% smaller)`
    );
    console.log("-----------------------------------\n");
  });

  it("both prompts cover all required instruction categories", () => {
    const chunk = makeChunk(xaiRaw);
    const compressed = buildCompressed(chunk);
    const xml = buildXml(chunk);

    const required = ["json", "severity", "confidence", "evidence", "filepath", "linenumber"];

    for (const keyword of required) {
      if (keyword === "filepath") {
        assert.ok(compressed.prompt.toLowerCase().includes("file:"));
      } else {
        assert.ok(compressed.prompt.toLowerCase().includes(keyword));
      }
      assert.ok(xml.toLowerCase().includes(keyword));
    }
  });

  it("runs live review against xai.ts and scores recall / precision", {
    timeout: 600_000,
  }, async () => {
    const skipLive = process.env.SKIP_LIVE_LLM === "true";
    if (skipLive) {
      console.log("SKIP_LIVE_LLM=true. Skipping live LLM benchmark");
      return;
    }

    const chunk = makeChunk(xaiRaw);
    const compressed = buildCompressed(chunk);
    const xmlPrompt = buildXml(chunk);

    let compressedScore: PromptScore;
    let xmlScore: PromptScore;

    try {
      const t0 = performance.now();
      const compressedRaw = await callLlm(compressed.prompt);
      const t1 = performance.now();

      const t2 = performance.now();
      const xmlRaw = await callLlm(xmlPrompt);
      const t3 = performance.now();

      compressedScore = scoreResponse(
        compressed.metrics.version,
        compressed.metrics.tokenCount,
        compressed.prompt.length,
        Math.round((compressed.metrics.tokenCount / 1_000_000) * 0.5 * 10_000) / 10_000,
        compressedRaw,
        t1 - t0
      );

      xmlScore = scoreResponse(
        "xml-original",
        countTokens(xmlPrompt),
        xmlPrompt.length,
        Math.round((countTokens(xmlPrompt) / 1_000_000) * 0.5 * 10_000) / 10_000,
        xmlRaw,
        t3 - t2
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`Live LLM unavailable: ${msg}`);
      return;
    }

    if (!compressedScore.jsonValid) {
      console.log("⚠️  Compressed prompt returned non-JSON response. Skipping structural checks");
    }
    if (!xmlScore.jsonValid) {
      console.log("⚠️  XML prompt returned non-JSON response. Skipping structural checks");
    }

    assert.ok(compressedScore.tokenCount < xmlScore.tokenCount);

    console.log("\n========== PROMPT BENCHMARK REPORT ==========");
    console.log(
      `| Metric            | Compressed (${compressedScore.version}) | XML (${xmlScore.version}) |`
    );
    console.log(`|-------------------|--------------------------|---------------------|`);
    console.log(
      `| Tokens            | ${String(compressedScore.tokenCount).padEnd(24)} | ${String(xmlScore.tokenCount).padEnd(19)} |`
    );
    console.log(
      `| Cost (USD)        | ${String(compressedScore.estimatedCostUsd).padEnd(24)} | ${String(xmlScore.estimatedCostUsd).padEnd(19)} |`
    );
    console.log(
      `| Latency (ms)      | ${String(compressedScore.responseMs?.toFixed(0) ?? "N/A").padEnd(24)} | ${String(xmlScore.responseMs?.toFixed(0) ?? "N/A").padEnd(19)} |`
    );
    console.log(
      `| Issues Found      | ${String(compressedScore.issuesFound).padEnd(24)} | ${String(xmlScore.issuesFound).padEnd(19)} |`
    );
    console.log(
      `| False Positives   | ${String(compressedScore.falsePositives).padEnd(24)} | ${String(xmlScore.falsePositives).padEnd(19)} |`
    );
    console.log(
      `| Recall            | ${String(compressedScore.recall.toFixed(2)).padEnd(24)} | ${String(xmlScore.recall.toFixed(2)).padEnd(19)} |`
    );
    console.log(
      `| Precision         | ${String(compressedScore.precision.toFixed(2)).padEnd(24)} | ${String(xmlScore.precision.toFixed(2)).padEnd(19)} |`
    );
    console.log(
      `| JSON Valid        | ${String(compressedScore.jsonValid).padEnd(24)} | ${String(xmlScore.jsonValid).padEnd(19)} |`
    );
    console.log("=============================================\n");
  });
});
