import type { DiffChunk } from "@/review/diff-types";

export function buildAnnotatedDiff(chunk: DiffChunk): string {
  if (chunk.hunks.length === 0) return chunk.raw;

  const lines: string[] = [];

  for (const hunk of chunk.hunks) {
    lines.push(hunk.header);
    for (const line of hunk.lines) {
      const num = String(line.lineNumber).padStart(4);
      if (line.type === "add") {
        lines.push(`+${num} | ${line.content}`);
      } else if (line.type === "remove") {
        lines.push(`-     | ${line.content}`);
      } else {
        lines.push(` ${num} | ${line.content}`);
      }
    }
  }

  return lines.join("\n");
}
