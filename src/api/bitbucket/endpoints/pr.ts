import type { Redis } from "ioredis";

import { createChildLogger } from "@/observability/logger";
import type { CodeSearchResult } from "@/platform/types";
import {
  getCachedFile,
  setCachedFile,
} from "@/utils/file-cache";
import { API_BASE, baseClient, bitbucketRequest } from "../client.ts";

const logger = createChildLogger({ component: "bitbucket-pr" });

async function fetchFileAtCommitRaw(
  repo: string,
  filePath: string,
  commitHash: string
): Promise<string> {
  logger.info({ repo, filePath, commitHash }, "Fetching file at commit");
  const client = baseClient.extend({ headers: { Accept: "text/plain" } });
  const url = `${API_BASE}/repositories/${repo}/src/${commitHash}/${filePath}`;
  const text = await client.get(url).text();
  logger.info({ repo, filePath, bytes: text.length }, "File fetched");
  return text;
}

export async function fetchFileAtCommit(
  repo: string,
  filePath: string,
  commitHash: string,
  redis?: Redis
): Promise<string> {
  if (redis) {
    const cached = await getCachedFile(redis, repo, commitHash, filePath);
    if (cached !== null) {
      logger.debug({ repo, filePath, commitHash }, "File cache hit");
      return cached;
    }
  }

  const text = await fetchFileAtCommitRaw(repo, filePath, commitHash);

  if (redis) {
    await setCachedFile(redis, repo, commitHash, filePath, text).catch((err) =>
      logger.warn({ err, repo, filePath }, "Failed to cache file")
    );
  }

  return text;
}

interface SrcValue {
  path: string;
  type: "commit_file" | "commit_directory";
}

interface SrcResponse {
  values: SrcValue[];
  next?: string;
  size: number;
}

async function scanDirectory(
  repo: string,
  commitHash: string,
  dir: string,
  pattern: string,
  ext: string | undefined,
  redis: Redis | undefined,
  maxResults: number,
  results: CodeSearchResult[],
  visited: Set<string>
): Promise<string[]> {
  let pageUrl = `${API_BASE}/repositories/${repo}/src/${commitHash}/${dir}?pagelen=100`;
  let filesScanned = 0;
  const MAX_FILES_SCANNED = 200;
  const newDirs: string[] = [];

  while (pageUrl && filesScanned < MAX_FILES_SCANNED && results.length < maxResults) {
    const resp = await baseClient.get(pageUrl).json<SrcResponse>();

    for (const v of resp.values) {
      if (results.length >= maxResults || filesScanned >= MAX_FILES_SCANNED) break;

      if (v.type === "commit_directory") {
        if (!visited.has(v.path)) newDirs.push(v.path);
        continue;
      }

      if (ext && !v.path.endsWith(ext)) continue;

      filesScanned++;
      await searchFile(repo, commitHash, v.path, pattern, redis, maxResults, results);
    }

    pageUrl = resp.next ?? "";
  }

  return newDirs;
}

async function searchFile(
  repo: string,
  commitHash: string,
  filePath: string,
  pattern: string,
  redis: Redis | undefined,
  maxResults: number,
  results: CodeSearchResult[],
): Promise<void> {
  try {
    const text = await fetchFileAtCommit(repo, filePath, commitHash, redis);
    const lines = text.split("\n");
    const lowerPattern = pattern.toLowerCase();
    for (let i = 0; i < lines.length && results.length < maxResults; i++) {
      if (lines[i].toLowerCase().includes(lowerPattern)) {
        results.push({ path: filePath, lineNumber: i + 1, line: lines[i].trim() });
      }
    }
  } catch {
    // binary files throw on raw content fetch
  }
}

export async function searchCodeAtCommit(
  repo: string,
  commitHash: string,
  pattern: string,
  glob?: string,
  maxResults = 20,
  redis?: Redis
): Promise<CodeSearchResult[]> {
  logger.info({ repo, commitHash, pattern, glob }, "Searching code at commit");
  const ext = glob?.replace("*", "");
  const results: CodeSearchResult[] = [];
  const queued: string[] = [""];
  const visited = new Set<string>();

  while (queued.length > 0 && results.length < maxResults) {
    const dir = queued.shift()!;
    if (visited.has(dir)) continue;
    visited.add(dir);

    const newDirs = await scanDirectory(repo, commitHash, dir, pattern, ext, redis, maxResults, results, visited);
    queued.push(...newDirs);
  }

  logger.info({ repo, results: results.length }, "Code search completed");
  return results;
}

export async function fetchDiff(diffHref: string): Promise<string> {
  if (!diffHref) throw new Error("diffHref missing");
  logger.info({ diffHref }, "Fetching diff");
  const client = baseClient.extend({ headers: { Accept: "text/plain" } });
  const text = await client.get(diffHref).text();
  logger.info({ bytes: text.length }, "Diff fetched");
  return text;
}

export async function getPRDetails(repo: string, prId: number): Promise<unknown> {
  return bitbucketRequest(
    "GET",
    `/repositories/${repo}/pullrequests/${prId}`,
    undefined,
    undefined,
    10_000
  );
}

export async function assignPR(repo: string, prId: number, accountId: string): Promise<unknown> {
  logger.info({ repo, prId, accountId }, "Assigning PR");
  const result = await bitbucketRequest("PUT", `/repositories/${repo}/pullrequests/${prId}`, {
    assignee: { account_id: accountId },
  });
  logger.info({ repo, prId, accountId }, "PR assigned");
  return result;
}

export async function updatePRStatus(
  repo: string,
  commitHash: string,
  options: {
    state: "SUCCESSFUL" | "FAILED" | "INPROGRESS";
    key: string;
    name: string;
    description: string;
    prId: number;
  }
): Promise<unknown> {
  const { state, key, name, description, prId } = options;
  const url = `https://bitbucket.org/${repo}/pull-requests/${prId}`;
  logger.info({ repo, commitHash, key, state }, "Updating PR status");
  const result = await bitbucketRequest(
    "POST",
    `/repositories/${repo}/commit/${commitHash}/statuses/build`,
    {
      state,
      key,
      name,
      description,
      url,
    }
  );
  logger.info({ repo, commitHash, key, state }, "PR status updated");
  return result;
}
