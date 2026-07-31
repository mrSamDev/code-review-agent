import ky, { HTTPError } from "ky";
import { getConfig } from "@/config";
import { createChildLogger } from "@/observability/logger";
import { githubBreaker } from "@/utils/circuit-breakers";

const logger = createChildLogger({ component: "github" });

export const API_BASE = "https://api.github.com";
export const DEFAULT_TIMEOUT = 30_000;
export const FAST_TIMEOUT = 10_000;

function resolveToken(): string {
  const t = getConfig().GITHUB_ACCESS_TOKEN;
  if (!t) {
    throw new Error("GITHUB_ACCESS_TOKEN missing");
  }
  return t;
}

export const githubClient = ky.create({
  prefix: API_BASE,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/vnd.github+json",
  },
  timeout: DEFAULT_TIMEOUT,
  hooks: {
    beforeRequest: [
      (state) => {
        state.request.headers.set("Authorization", `Bearer ${resolveToken()}`);
        logger.debug({ method: state.request.method, url: state.request.url }, "GitHub req");
      },
    ],
    afterResponse: [
      (state) => {
        logger.debug({ status: state.response.status, url: state.request.url }, "GitHub res");
        return state.response;
      },
    ],
  },
});

function jitter(): number {
  return Math.floor(Math.random() * 1000);
}

export async function githubRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
  timeoutMs = DEFAULT_TIMEOUT,
  retries = 1
): Promise<T> {
  return githubBreaker.call(async () => {
    const client = extraHeaders
      ? githubClient.extend({ headers: extraHeaders, timeout: timeoutMs })
      : githubClient.extend({ timeout: timeoutMs });
    const url = path.startsWith("http") ? path : path;

    try {
      const response = await client[method.toLowerCase() as "get" | "post" | "put" | "patch"](url, {
        ...(body ? { json: body } : {}),
      });
      if (response.status === 204 || response.headers.get("content-length") === "0") {
        return undefined as T;
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof HTTPError) {
        const status = error.response.status;
        if (status === 401) {
          if (retries > 1) {
            throw new Error(`GitHub auth failed after token reload: ${path}`);
          }
          return githubRequest(method, path, body, extraHeaders, timeoutMs, retries + 1);
        }
        if (status === 429) {
          if (retries >= 3) {
            throw new Error(`GitHub rate limit exceeded after ${retries} attempts: ${path}`);
          }
          const reset = parseInt(error.response.headers.get("x-ratelimit-reset") ?? "0", 10);
          const wait = Math.min(Math.max(reset * 1000 - Date.now(), 1000), 60_000);
          logger.warn({ reset, wait, retries, path }, "GitHub rate limited, retrying");
          await new Promise((r) => setTimeout(r, wait + jitter()));
          return githubRequest(method, path, body, extraHeaders, timeoutMs, retries + 1);
        }
        const text = await error.response.text().catch(() => "Unknown error");
        throw new Error(`GitHub API error: ${status} ${text}`);
      }
      throw error;
    }
  });
}
