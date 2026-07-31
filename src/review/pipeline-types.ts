import type { DiffChunk } from "@/review/diff-types";
import type { ReviewComment } from "@/review/parse-response";

export interface RetrievalResult {
  memoryContext: string;
  /** How the memory context was sourced */
  retrievalSource: "hybrid_retrieval" | "atom_retrieval" | "none";
  /** Number of patterns/clusters used in context */
  patternCount: number;
  /** Number of clusters from retrieval pipeline */
  clusterCount: number;
  rejectedItems: Array<{ tag: string; rank: number; tokens: number; reason: string }>;
  contextTokenCount: number;
}

export interface DiffStageResult {
  chunks: DiffChunk[];
  reviewable: DiffChunk[];
  skipped: string[];
}

export interface RulesStageResult {
  rendered: string;
}

export interface MemoryStageResult {
  memoryContext: string;
  retrievalResult: RetrievalResult;
}

export interface ReviewStageResult {
  comments: ReviewComment[];
  chunkErrors: number;
}

export interface PersistStageResult {
  commentsPosted: number;
}

export const EMPTY_RETRIEVAL: RetrievalResult = {
  memoryContext: "",
  retrievalSource: "none",
  patternCount: 0,
  clusterCount: 0,
  rejectedItems: [],
  contextTokenCount: 0,
};
