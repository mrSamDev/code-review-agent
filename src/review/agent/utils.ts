import { z } from "zod";
import type { AgentMessage, Tool, ToolCall, ToolCallRecord } from "@/review/agent/types";
import type { DiffChunk } from "@/review/diff-types";
import type { ReviewComment } from "@/review/parse-response";
import { parseResponse } from "@/review/parse-response";
import { getSharedEncoder } from "@/utils/tiktoken";

const ENCODER = getSharedEncoder();

export function countTokens(text: string): number {
  try {
    return ENCODER.encode(text).length;
  } catch {
    return Math.ceil(text.length / 4);
  }
}

export function toolToDefinition(tool: Tool): {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
} {
  try {
    return {
      name: tool.name,
      description: tool.description,
      parameters: z.toJSONSchema(tool.parameters) as Record<string, unknown>,
    };
  } catch {
    return { name: tool.name, description: tool.description, parameters: { type: "object" } };
  }
}

export function getAddedLineNumbers(chunk: DiffChunk): Set<number> {
  const added = new Set<number>();
  for (const hunk of chunk.hunks) {
    for (const line of hunk.lines) {
      if (line.type === "add") added.add(line.lineNumber);
    }
  }
  return added;
}

export function filterFindings(comments: ReviewComment[], chunk: DiffChunk): ReviewComment[] {
  const addedLines = getAddedLineNumbers(chunk);
  return comments.filter((c) => {
    if (c.confidence === "low" && c.severity !== "error") return false;
    if (!addedLines.has(c.lineNumber)) return false;
    return true;
  });
}


export function parseFindingsFromText(
  content: string | undefined | null,
  filePath: string,
  chunk: DiffChunk
): ReviewComment[] | null {
  if (!content?.trim()) return null;
  const parsed = parseResponse(content, filePath);
  if (!parsed.ok) return null;
  return filterFindings(parsed.comments, chunk);
}

export function parseLastDitchFindings(
  messages: AgentMessage[],
  filePath: string,
  chunk: DiffChunk
): ReviewComment[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === "assistant" && msg.content) {
      const findings = parseFindingsFromText(msg.content, filePath, chunk);
      if (findings?.length) return findings;
    }
  }
  return [];
}

export function validateFindings(
  call: ToolCall,
  tools: Map<string, Tool>,
  chunk: DiffChunk
): ReviewComment[] {
  const tool = tools.get("submit_findings");
  if (!tool) return [];
  const parsed = tool.parameters.safeParse(call.arguments);
  if (!parsed.success) return [];
  const args = parsed.data as { findings: ReviewComment[] };
  return filterFindings(args.findings, chunk);
}

export function truncateToTokens(text: string, maxTokens: number): string {
  const encoded = ENCODER.encode(text);
  if (encoded.length <= maxTokens) return text;
  const sliced = encoded.slice(0, maxTokens);
  return `${ENCODER.decode(sliced)}\n...[truncated]`;
}

const TOOL_TEXT_KEYS: Record<string, string> = {
  get_full_file: "path",
  query_memory: "query",
  search_codebase: "pattern",
};

export function markReferencedCalls(calls: ToolCallRecord[], findings: ReviewComment[]): void {
  const text = findings
    .map((f) => `${f.evidence ?? ""} ${f.comment ?? ""}`)
    .join(" ")
    .toLowerCase();
  for (const call of calls) {
    if (call.wasReferenced) continue;
    const key = TOOL_TEXT_KEYS[call.toolName];
    if (!key) continue;
    const value = call.args?.[key];
    if (value && text.includes(String(value).toLowerCase())) {
      call.wasReferenced = true;
    }
  }
}
