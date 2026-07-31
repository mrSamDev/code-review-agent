import path from "node:path";
import { z } from "zod";
import { createChildLogger } from "@/observability/logger";
import type { Tool } from "@/review/agent/types";
import type { DiffChunk } from "@/review/diff-types";
import { normalizeFilePath } from "@/review/parse-response";

const logger = createChildLogger({ component: "agent-tool" });

export function sanitizePath(raw: string): string {
  const normalized = path.normalize(raw.trim());
  const segments = normalized.split(path.sep).filter((s) => s !== "" && s !== ".");
  const cleaned = segments.filter((s) => s !== "..");
  return cleaned.join("/");
}

export function isPathInRepo(filePath: string): boolean {
  return !filePath.split("/").some((p) => p === "..");
}

function getAddedLineRange(
  chunk: DiffChunk,
  targetPath: string
): { first: number; last: number } | null {
  const isChunkFile = normalizeFilePath(chunk.filePath) === normalizeFilePath(targetPath);
  if (!isChunkFile) return null;

  let first = 0;
  let last = 0;

  for (const hunk of chunk.hunks) {
    for (const line of hunk.lines) {
      if (line.type === "add") {
        if (first === 0 || line.lineNumber < first) first = line.lineNumber;
        if (line.lineNumber > last) last = line.lineNumber;
      }
    }
  }

  if (first === 0) return null;
  return { first, last };
}

export function extractSemanticWindow(raw: string, chunk: DiffChunk, targetPath: string): string {
  const lines = raw.split("\n");
  const range = getAddedLineRange(chunk, targetPath);

  if (!range) {
    const end = Math.min(160, lines.length);
    return lines.slice(0, end).join("\n");
  }

  const start = Math.max(0, range.first - 80 - 1);
  let end = Math.min(lines.length, range.last + 80);
  if (end - start > 160) end = start + 160;

  return lines.slice(start, end).join("\n");
}

export const getFullFileTool: Tool = {
  name: "get_full_file",
  description:
    "Read a ±80 line window from a file at the PR commit. " +
    "Use when the diff lacks enough context to judge correctness. " +
    "Max 160 lines returned. Max 5 calls per review.",
  parameters: z.object({
    path: z.string().min(1).describe("File path relative to repo root"),
  }),

  async execute(args, ctx) {
    const { path: rawPath } = args as { path: string };
    const normalized = sanitizePath(rawPath);

    if (!isPathInRepo(normalized)) {
      return "Error: path outside repo or contains traversal";
    }

    try {
      const raw = await ctx.platform.fetchFileAtCommit(ctx.repo, normalized, ctx.commitHash);

      if (!raw || raw.includes("\0")) {
        return "Error: binary or unreadable file";
      }

      if (raw.length > 500 * 1024) {
        return "Error: file exceeds 500KB limit";
      }

      const window = extractSemanticWindow(raw, ctx.chunk, normalized);
      return window;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({ repo: ctx.repo, path: normalized, err: message }, "fetchFileAtCommit failed");
      return `Error: could not fetch file. ${message}`;
    }
  },
};
