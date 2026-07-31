import type { DiffChunk } from "@/review/diff-types";
import type { ReviewComment } from "@/review/parse-response";

/** Pure fn — no I/O, no logging. */
export function classifyChunks(chunks: DiffChunk[]): {
  reviewable: DiffChunk[];
  skipped: string[];
} {
  const reviewable = chunks.filter((c) => !["json", "other"].includes(c.fileType));
  const skipped = chunks
    .filter((c) => ["json", "other"].includes(c.fileType))
    .map((c) => c.filePath);
  return { reviewable, skipped };
}

/**
 * Pure fn — no I/O, no logging. Caller logs removed count.
 */
export function filterLowConfidence(
  comments: ReviewComment[],
  enabled: boolean = true
): { filtered: ReviewComment[]; removed: number } {
  if (!enabled) return { filtered: comments, removed: 0 };

  const filtered = comments.filter((c) => c.confidence !== "low");
  const removed = comments.length - filtered.length;
  return { filtered, removed };
}
