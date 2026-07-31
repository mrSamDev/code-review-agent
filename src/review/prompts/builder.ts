import {
  ASYNC_RULES,
  BACKEND_RULES,
  CORRECTNESS_RULES,
  FALSE_POSITIVE_RULES,
  FRONTEND_RULES,
  FS_RULES,
  LANGUAGE_BLOCKS,
  PARSE_RULES,
} from "@/review/prompts/rule-blocks";
import { COMMENT_STYLE_RULES, COMPACT_EXAMPLES, COMPACT_SCHEMA } from "@/review/prompts/schema";

export const PROMPT_VERSION = "2.0.0-compressed";

export const CORE_REVIEW_RULES = [
  `- Report only evidence-backed findings observable from code`,
  `- Context lines may be used for reasoning, but findings must map to added lines only`,
  `- Group duplicate root-cause findings into one issue where possible`,
  `- Keep comments concise and factual`,
  `- Explain runtime or business impact in <=2 sentences`,
  `- Avoid speculative wording`,
  `- Prefer deterministic technical language`,
  `- Ignore: style, formatting, naming`,
] as const;

export const SEVERITY_SECTION = [
  `SEVERITY:`,
  `- error: runtime crash, security issue, data corruption, financial integrity issue`,
  `- warning: scalability risk, observability gap, reliability issue, shared mutable state`,
  `- suggestion: optimization, maintainability improvement, non-critical hardening`,
] as const;

export const CONFIDENCE_SECTION = [
  `CONFIDENCE:`,
  `- high: evidence is directly visible in the diff with no inference required`,
  `- medium: evidence requires reading surrounding context or one reasonable inference`,
  `- low: speculative — requires assumptions about code outside the diff; omit unless severity is error`,
] as const;

export interface PromptMetrics {
  version: string;
  tokenCount: number;
  injectedRules: string[];
}

export interface PromptResult {
  prompt: string;
  metrics: PromptMetrics;
}

import { getConfig } from "@/config";
import type { DiffChunk } from "@/review/diff-types";
import { buildAnnotatedDiff } from "@/review/prompts/diff-annotator";
import { attempt } from "@/utils/result";
import { getSharedEncoder } from "@/utils/tiktoken";

const ENCODER = getSharedEncoder();

function countTokens(text: string): number {
  const [error, tokens] = attempt(() => ENCODER.encode(text));
  if (error) {
    return Math.ceil(text.length / 4);
  }
  return tokens.length;
}

function isBackendChunk(type: string): boolean {
  return ["ts", "js", "php"].includes(type);
}

function isFrontendChunk(path: string, raw: string): boolean {
  return path.includes("react") || raw.includes("jsx") || raw.includes("v-");
}

function hasAsyncPatterns(raw: string): boolean {
  return /\b(async|await|promise)\.?\b/.test(raw) || raw.includes(".then(");
}

function hasFsPatterns(raw: string): boolean {
  return raw.includes("fs.") || raw.includes("readfile") || raw.includes("writefile") || raw.includes("createreadstream");
}

function hasSqlPatterns(raw: string): boolean {
  return raw.includes("sql") || raw.includes("query(") || raw.includes("select ") || raw.includes("insert ");
}

function hasParsePatterns(raw: string): boolean {
  return raw.includes("json.parse") || raw.includes("eval(") || raw.includes("new function");
}

export function detectRelevantRules(chunk: DiffChunk): string[] {
  const raw = chunk.raw.toLowerCase();
  const path = chunk.filePath.toLowerCase();
  const type = chunk.fileType;
  const checks: string[] = [];

  if (isBackendChunk(type)) checks.push("backend");
  if (isFrontendChunk(path, raw)) checks.push("frontend");
  if (hasAsyncPatterns(raw)) checks.push("async");
  if (hasFsPatterns(raw)) checks.push("fs");
  if (hasSqlPatterns(raw)) checks.push("sql");
  if (hasParsePatterns(raw)) checks.push("parse");

  return checks;
}

export function buildRuleBlocks(detected: string[], fileType: string): string[] {
  const blocks: string[] = [];

  const lang = LANGUAGE_BLOCKS[fileType] || LANGUAGE_BLOCKS.default;
  blocks.push(lang);
  blocks.push(CORRECTNESS_RULES);

  if (detected.includes("backend") || detected.includes("sql")) blocks.push(BACKEND_RULES);
  if (detected.includes("frontend")) blocks.push(FRONTEND_RULES);
  if (detected.includes("async")) blocks.push(ASYNC_RULES);
  if (detected.includes("fs")) blocks.push(FS_RULES);
  if (detected.includes("parse")) blocks.push(PARSE_RULES);

  blocks.push(FALSE_POSITIVE_RULES);

  return blocks;
}

export function buildDiffNote(chunk: DiffChunk): string {
  if (chunk.hunks.length > 0) {
    return `DIFF FORMAT: +LINE| = added line (use LINE as lineNumber), -| = removed (no new-file line, do not flag), LINE| = context (do not flag)`;
  }
  const hasMarkers = /^[+-]/m.test(chunk.raw);
  return hasMarkers
    ? `DIFF FORMAT: + = added (review target), - = removed (ignore), no prefix = context`
    : `FULL FILE: review every line`;
}

export function buildPrompt(
  chunk: DiffChunk,
  rulesText?: string,
  memoryContext?: string
): PromptResult {
  const detected = detectRelevantRules(chunk);
  const ruleBlocks = buildRuleBlocks(detected, chunk.fileType);

  const sections: string[] = [
    `ROLE: Senior security and correctness reviewer`,
    `FILE: ${chunk.filePath}`,
    `TYPE: ${chunk.fileType}`,
    buildDiffNote(chunk),
    `RULES:`,
    ...CORE_REVIEW_RULES,
    ...ruleBlocks,
    COMMENT_STYLE_RULES,
  ];

  if (memoryContext) {
    const cap = getConfig().MEMORY_CONTEXT_TOKEN_CAP;
    let mc = memoryContext;
    if (countTokens(mc) > cap) {
      const ratio = cap / countTokens(mc);
      mc = mc.slice(0, Math.floor(mc.length * ratio * 0.95));
      while (countTokens(mc) > cap && mc.length > 0) mc = mc.slice(0, Math.floor(mc.length * 0.9));
      mc += "\n…[truncated]";
    }
    sections.push(`MEMORY:\n${mc}`);
  }
  if (rulesText) sections.push(`REPO RULES:\n${rulesText}`);

  sections.push(
    ...SEVERITY_SECTION,
    ...CONFIDENCE_SECTION,
    `OUTPUT: JSON array only. No markdown. No prose.`,
    COMPACT_SCHEMA,
    `EXAMPLES:`,
    COMPACT_EXAMPLES,
    `FINAL RULES:`,
    `- Only report evidence-backed findings`,
    `- Review only added (+) lines in diffs`,
    `- Output valid JSON only`,
    `---`,
    buildAnnotatedDiff(chunk)
  );

  const prompt = sections.join("\n\n");
  const tokens = countTokens(prompt);

  return {
    prompt,
    metrics: {
      version: PROMPT_VERSION,
      tokenCount: tokens,
      injectedRules: detected,
    },
  };
}
