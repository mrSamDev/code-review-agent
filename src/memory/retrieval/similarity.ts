// Shared message similarity utilities.
// Single source of truth — consumed by dedupe.ts and cluster.ts.

import { getLogger } from "@/observability/logger";

const _logger = getLogger();

export function normalizeMessage(message: string): string {
  return message
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.,;:!?]/g, "")
    .trim();
}

/**
 * Fast word-set overlap. Fallback when embeddings unavailable.
 * Returns 0–1 where 1 = identical word sets.
 */
export function computeJaccardSimilarity(a: string, b: string): number {
  const normA = normalizeMessage(a);
  const normB = normalizeMessage(b);

  if (normA === normB) return 1.0;

  const wordsA = new Set(normA.split(" "));
  const wordsB = new Set(normB.split(" "));

  const intersection = [...wordsA].filter((w) => wordsB.has(w)).length;
  const union = new Set([...wordsA, ...wordsB]).size;

  return union > 0 ? intersection / union : 0;
}

/**
 * Compute message similarity. Currently Jaccard; will be upgraded to
 * vector cosine similarity using pre-computed embeddings.
 */
export function computeMessageSimilarity(a: string, b: string): number {
  return computeJaccardSimilarity(a, b);
}
