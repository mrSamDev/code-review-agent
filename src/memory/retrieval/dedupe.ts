// Near-duplicate suppression
// Collapse findings with Jaccard similarity > threshold and same normalized message

import { duplicateCollapseRate } from "@/memory/retrieval/instrumentation";
import { computeMessageSimilarity } from "@/memory/retrieval/similarity";
import { getLogger } from "@/observability/logger";

const logger = getLogger();

export interface DedupeCandidate {
  id: string;
  message: string;
  similarity: number;
  rank: number;
  filePath: string;
  category: string;
  severity: string;
  repo: string;
  createdAt: Date;
  resolutionRate: number;
  recencyScore: number;
  pathBoost: number;
}

export interface DedupeResult {
  exemplar: DedupeCandidate;
  similarCount: number;
  similarIds: string[];
}

const DEDUPE_CAP = 500;

export function collapseDuplicates(
  candidates: DedupeCandidate[],
  threshold: number = 0.95
): DedupeResult[] {
  const startTime = Date.now();

  // Guard: O(n²) comparison. Cap at 500 to prevent event loop blocking.
  if (candidates.length > DEDUPE_CAP) {
    logger.warn(
      { inputCount: candidates.length, capped: DEDUPE_CAP },
      "Dedupe input exceeded cap; truncating"
    );
    candidates = candidates.slice(0, DEDUPE_CAP);
  }

  const results: DedupeResult[] = [];
  const used = new Set<string>();

  const sorted = [...candidates].sort((a, b) => b.rank - a.rank);

  for (const candidate of sorted) {
    if (used.has(candidate.id)) continue;

    const similar: DedupeCandidate[] = [candidate];
    const similarIds: string[] = [];

    for (const other of sorted) {
      if (used.has(other.id) || other.id === candidate.id) continue;

      if (other.category !== candidate.category || other.severity !== candidate.severity) {
        continue;
      }

      const msgSimilarity = computeMessageSimilarity(candidate.message, other.message);

      if (msgSimilarity >= threshold) {
        similar.push(other);
        similarIds.push(other.id);
        used.add(other.id);
      }
    }

    used.add(candidate.id);

    results.push({
      exemplar: candidate,
      similarCount: similar.length - 1,
      similarIds,
    });
  }

  const latencyMs = Date.now() - startTime;
  const totalCandidates = candidates.length;
  const collapsedCount = results.reduce((sum, r) => sum + r.similarCount, 0);
  const collapseRate = totalCandidates > 0 ? collapsedCount / totalCandidates : 0;

  logger.debug(
    {
      totalCandidates,
      uniqueGroups: results.length,
      collapsedCount,
      collapseRate: collapseRate.toFixed(2),
      latencyMs,
    },
    "Duplicate collapse completed"
  );

  duplicateCollapseRate.observe(collapseRate);

  return results;
}

export function formatDedupedResults(results: DedupeResult[]): string[] {
  const lines: string[] = [];

  for (const result of results) {
    const exemplar = result.exemplar;
    lines.push(`- [${exemplar.category}] ${exemplar.message}`);

    if (result.similarCount > 0) {
      lines.push(`  (+${result.similarCount} similar findings)`);
    }
  }

  return lines;
}

export function getExemplars(results: DedupeResult[]): DedupeCandidate[] {
  return results.map((r) => r.exemplar);
}
