import { githubClient, githubRequest } from "@/api/github/client";
import { createChildLogger } from "@/observability/logger";
import type { CodeSearchResult } from "@/platform/types";

const logger = createChildLogger({ component: "github-pr" });

interface GHTextMatch {
  fragment: string;
  matches: Array<{ text: string }>;
}

interface GHSearchItem {
  path: string;
  name: string;
  text_matches?: GHTextMatch[];
}

interface GHSearchResponse {
  items: GHSearchItem[];
  total_count: number;
}

export async function searchCodeAtCommit(
  repo: string,
  _commitHash: string,
  pattern: string,
  glob?: string,
  maxResults = 20
): Promise<CodeSearchResult[]> {
  // Uses GitHub Search API which searches the default branch, not a specific commit.
  // In practice the PR's target branch includes the changed code being reviewed.
  let q = `${pattern} repo:${repo}`;
  if (glob) {
    const ext = glob.startsWith(".") ? glob.slice(1) : glob.replace("*", "");
    if (ext) q += ` extension:${ext}`;
  }

  logger.info({ repo, q, maxResults }, "Searching code via GitHub Search API");

  const url = `/search/code?q=${encodeURIComponent(q)}&per_page=${Math.min(maxResults, 50)}`;
  const data = await githubRequest<GHSearchResponse>("GET", url, undefined, {
    Accept: "application/vnd.github.v3.text-match+json",
  });

  const results: CodeSearchResult[] = [];
  for (const item of data.items ?? []) {
    const textMatches: GHTextMatch[] = item.text_matches ?? [{ fragment: pattern, matches: [] }];
    for (const tm of textMatches) {
      const matchText = tm.matches?.[0]?.text ?? tm.fragment ?? pattern;
      // Estimate line number from fragment — search API doesn't give exact line numbers
      const lineNumber = matchText ? Math.max(1, matchText.split("\n").length) : 1;
      if (results.length < maxResults) {
        results.push({ path: item.path, lineNumber, line: matchText.slice(0, 200).trim() });
      }
    }
  }

  logger.info({ repo, results: results.length }, "Code search completed");
  return results;
}

export async function fetchFileAtCommit(
  repo: string,
  filePath: string,
  commitHash: string
): Promise<string> {
  logger.info({ repo, filePath, commitHash }, "Fetching file at commit");
  const path = `/repos/${repo}/contents/${filePath}`;
  const res = await githubClient.get(path, {
    headers: { Accept: "application/vnd.github.v3.raw" },
    searchParams: { ref: commitHash },
  });
  const text = await res.text();
  logger.info({ repo, filePath, bytes: text.length }, "File fetched");
  return text;
}

export async function fetchDiff(repo: string, prId: number): Promise<string> {
  const path = `/repos/${repo}/pulls/${prId}`;
  logger.info({ repo, prId }, "Fetching diff");
  const res = await githubClient.get(path, {
    headers: { Accept: "application/vnd.github.v3.diff" },
  });
  const text = await res.text();
  logger.info({ repo, prId, bytes: text.length }, "Diff fetched");
  return text;
}

export async function getPRDetails(repo: string, prId: number): Promise<unknown> {
  return githubRequest("GET", `/repos/${repo}/pulls/${prId}`);
}

export async function assignPR(repo: string, prId: number, accountId: string): Promise<unknown> {
  logger.info({ repo, prId, accountId }, "Assigning PR");
  const result = await githubRequest("POST", `/repos/${repo}/issues/${prId}/assignees`, {
    assignees: [accountId],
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
  const targetUrl = `https://github.com/${repo}/pull/${prId}`;
  const ghState =
    state === "INPROGRESS" ? "pending" : state === "SUCCESSFUL" ? "success" : "failure";
  logger.info({ repo, commitHash, key, state: ghState }, "Updating PR status");
  const result = await githubRequest("POST", `/repos/${repo}/statuses/${commitHash}`, {
    state: ghState,
    context: name,
    description,
    target_url: targetUrl,
    key,
  });
  logger.info({ repo, commitHash, key, state: ghState }, "PR status updated");
  return result;
}
