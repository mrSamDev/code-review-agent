// Local clustering at retrieval time
// Cluster ONLY top 20-40 retrieved findings (not whole repo)
// Changes complexity from O(repo memory) to O(request memory)

import { computeMessageSimilarity } from "@/memory/retrieval/similarity";
import { getLogger } from "@/observability/logger";

const logger = getLogger();

export interface ClusterCandidate {
  id: string;
  filePath: string;
  message: string;
  category: string;
  severity: string;
  rank: number;
  similarity: number;
}

export interface FindingCluster {
  id: string;
  representative: ClusterCandidate;
  findings: ClusterCandidate[];
  occurrenceCount: number;
  resolutionRate: number;
  summary?: string;
  category: string;
  severity: string;
}

/**
 * Single-pass clustering by message similarity and path.
 * For production, consider HDBSCAN or agglomerative clustering.
 */
export function clusterRetrievedFindings(
  candidates: ClusterCandidate[],
  maxClusters: number = 10,
  similarityThreshold: number = 0.85
): FindingCluster[] {
  const startTime = Date.now();

  if (candidates.length === 0) return [];

  const sorted = [...candidates].sort((a, b) => b.rank - a.rank);

  // Take top N for clustering (20-40)
  const toCluster = sorted.slice(0, 40);

  const clusters: FindingCluster[] = [];
  const used = new Set<string>();

  for (const candidate of toCluster) {
    if (used.has(candidate.id)) continue;

    // Find similar findings using shared similarity utility
    const similar = toCluster.filter((other) => {
      if (used.has(other.id) || other.id === candidate.id) return false;
      if (other.category !== candidate.category || other.severity !== candidate.severity)
        return false;
      return computeMessageSimilarity(candidate.message, other.message) >= similarityThreshold;
    });

    used.add(candidate.id);
    for (const s of similar) used.add(s.id);

    const clusterMembers = [candidate, ...similar];
    const resolutionRate = computeClusterResolutionRate(clusterMembers);

    clusters.push({
      id: `cluster-${candidate.id.slice(0, 8)}`,
      representative: candidate,
      findings: clusterMembers,
      occurrenceCount: clusterMembers.length,
      resolutionRate,
      category: candidate.category,
      severity: candidate.severity,
    });

    if (clusters.length >= maxClusters) break;
  }

  // Add remaining unclustered findings as singletons
  for (const candidate of toCluster) {
    if (!used.has(candidate.id)) {
      clusters.push({
        id: `singleton-${candidate.id.slice(0, 8)}`,
        representative: candidate,
        findings: [candidate],
        occurrenceCount: 1,
        resolutionRate: candidate.rank, // use rank as proxy
        category: candidate.category,
        severity: candidate.severity,
      });
    }
  }

  const latencyMs = Date.now() - startTime;
  logger.debug(
    {
      inputCount: candidates.length,
      clusteredCount: toCluster.length,
      clusterCount: clusters.length,
      latencyMs,
    },
    "Retrieval-time clustering completed"
  );

  return clusters;
}

export function getTopClusters(clusters: FindingCluster[], n: number = 5): FindingCluster[] {
  return [...clusters].sort((a, b) => b.occurrenceCount - a.occurrenceCount).slice(0, n);
}

export function flattenClusters(clusters: FindingCluster[]): ClusterCandidate[] {
  return clusters.flatMap((c) => c.findings);
}

/**
 * Compute resolution rate for a cluster
 */
function computeClusterResolutionRate(members: ClusterCandidate[]): number {
  if (members.length === 0) return 0;

  // Simplified: use rank as proxy for outcome
  // In production, fetch actual outcomes from DB
  const avgRank = members.reduce((sum, m) => sum + m.rank, 0) / members.length;

  return Math.min(1, avgRank);
}
