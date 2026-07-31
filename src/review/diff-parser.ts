import parseDiffLib from "parse-diff";
import type { DiffChunk, DiffHunk, DiffLine, FileType } from "@/review/diff-types";

function classifyFile(filePath: string): FileType {
  const ext = filePath.split(".").pop()?.toLowerCase();
  const map: Record<string, FileType> = {
    php: "php",
    vue: "vue",
    ts: "ts",
    tsx: "ts",
    js: "js",
    jsx: "js",
    css: "css",
    scss: "css",
    json: "json",
  };
  return map[ext ?? ""] ?? "other";
}

export function parseDiff(rawDiff: string): DiffChunk[] {
  const chunks: DiffChunk[] = [];
  const fileSections = rawDiff.split(/^diff --git /m).filter(Boolean);

  for (const section of fileSections) {
    const chunk = parseFileSection(section);
    if (chunk) chunks.push(chunk);
  }

  return chunks;
}

function parseFileSection(section: string): DiffChunk | null {
  const fullSection = `diff --git ${section}`;
  const parsed = parseDiffLib(fullSection);
  if (parsed.length === 0) return null;

  const file = parsed[0];
  const to = file.to ?? "unknown";
  const from = file.from ?? "unknown";
  const filePath = to === "/dev/null" ? (from === "/dev/null" ? "unknown" : from) : to;

  return {
    filePath,
    fileType: classifyFile(filePath),
    isNew: !!file.new,
    isDeleted: !!file.deleted,
    hunks: file.chunks.map(parseChunk),
    raw: fullSection,
  };
}

function parseChunk(chunk: { content: string; newStart: number; changes: Array<{ type: string; content: string }> }): DiffHunk {
  const lines: DiffLine[] = [];
  let currentLine = chunk.newStart;

  for (const change of chunk.changes) {
    if (change.type === "add") {
      lines.push({ type: "add", content: change.content.slice(1), lineNumber: currentLine++ });
    } else if (change.type === "del") {
      lines.push({ type: "remove", content: change.content.slice(1), lineNumber: currentLine });
    } else if (change.type === "normal") {
      lines.push({ type: "context", content: change.content.slice(1), lineNumber: currentLine++ });
    }
  }

  return { header: chunk.content, newStart: chunk.newStart, lines };
}

export type { DiffChunk, DiffHunk, DiffLine, FileType };
