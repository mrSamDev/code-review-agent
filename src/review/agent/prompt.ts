import type { Tool } from "@/review/agent/types";
import type { DiffChunk } from "@/review/diff-types";
import {
  CORE_REVIEW_RULES,
  CONFIDENCE_SECTION,
  SEVERITY_SECTION,
  buildDiffNote,
  buildRuleBlocks,
  detectRelevantRules,
} from "@/review/prompts/builder";
import { buildAnnotatedDiff } from "@/review/prompts/diff-annotator";
import {
  COMMENT_STYLE_RULES,
  COMPACT_EXAMPLES,
  COMPACT_SCHEMA,
} from "@/review/prompts/schema";

export function buildAgentSystemPrompt(chunk: DiffChunk, tools: Tool[]): string {
  const toolDescriptions = tools
    .map((t) => `- ${t.name}: ${t.description}`)
    .join("\n");

  const detected = detectRelevantRules(chunk);
  const ruleBlocks = buildRuleBlocks(detected, chunk.fileType);

  const sections = [
    `ROLE: Senior security and correctness reviewer`,
    `RULES:`,
    ...CORE_REVIEW_RULES,
    ...ruleBlocks,
    COMMENT_STYLE_RULES,
    ...SEVERITY_SECTION,
    ...CONFIDENCE_SECTION,
    `TOOLS:`,
    `You have access to the following tools. Call them by name with valid JSON arguments.`,
    toolDescriptions,
    `OUTPUT:`,
    `When ready, call submit_findings with a JSON array of findings.`,
    `Do not return plain text or markdown outside tool calls.`,
    COMPACT_SCHEMA,
    `EXAMPLES:`,
    COMPACT_EXAMPLES,
    `FINAL RULES:`,
    `- Only report evidence-backed findings`,
    `- Review only added (+) lines in diffs`,
    `- Output valid JSON only through submit_findings`,
  ];

  return sections.join("\n\n");
}

export function buildAgentUserPrompt(chunk: DiffChunk): string {
  const sections = [
    `FILE: ${chunk.filePath}`,
    `TYPE: ${chunk.fileType}`,
    buildDiffNote(chunk),
    `---`,
    buildAnnotatedDiff(chunk),
  ];

  return sections.join("\n\n");
}
