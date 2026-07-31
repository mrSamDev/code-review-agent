import { createHash } from "node:crypto";

import type { DiffChunk } from "@/review/diff-types";

export interface CacheKey {
  filePath: string;
  chunkHash: string;
  rulesHash: string;
}

export function buildCacheKey(chunk: DiffChunk, rulesText?: string): CacheKey {
  const chunkHash = createHash("sha256").update(chunk.raw).digest("hex");
  const rulesHash = rulesText ? createHash("sha256").update(rulesText).digest("hex") : "none";
  return { filePath: chunk.filePath, chunkHash, rulesHash };
}
