import ky, { HTTPError } from "ky";
import { getConfig } from "@/config";
import { createChildLogger } from "@/observability/logger";
import { bitbucketBreaker } from "@/utils/circuit-breakers";

const logger = createChildLogger({ component: "bitbucket" });

export const API_BASE = "https://api.bitbucket.org/2.0";
export const DEFAULT_TIMEOUT = 30_000;
export const FAST_TIMEOUT = 10_000;

export interface BitbucketComment {
  id: number | string;
  content?: { raw?: string };
  inline?: { path?: string; to?: number };
}

function resolveToken(): string {
  const t = getConfig().BITBUCKET_ACCESS_TOKEN;
  if (!t) {
    throw new Error("BITBUCKET_ACCESS_TOKEN missing (should have been validated at startup)");
  }
  return t;
}

export const baseClient = ky.create({
  headers: {
    "Content-Type": "application/json",
  },
  timeout: DEFAULT_TIMEOUT,
  hooks: {
    beforeRequest: [
      (state) => {
        state.request.headers.set("Authorization", `Bearer ${resolveToken()}`);
        logger.debug({ method: state.request.method, url: state.request.url }, "Bitbucket req");
      },
    ],
    afterResponse: [
      (state) => {
        logger.debug({ status: state.response.status, url: state.request.url }, "Bitbucket res");
        return state.response;
      },
    ],
  },
});

export async function bitbucketRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
  timeoutMs = DEFAULT_TIMEOUT,
  retries = 1
): Promise<T> {
  return bitbucketBreaker.call(async () => {
    const client = extraHeaders
      ? baseClient.extend({ headers: extraHeaders, timeout: timeoutMs })
      : baseClient.extend({ timeout: timeoutMs });
    const url = path.startsWith("http") ? path : `${API_BASE}${path}`;

    try {
      const response = await client[method.toLowerCase() as "get" | "post" | "put"](url, {
        ...(body ? { json: body } : {}),
      });

      if (response.status === 204 || response.headers.get("content-length") === "0") {
        return undefined as T;
      }

      return (await response.json()) as T;
    } catch (error) {
      return handleBitbucketError(error, method, path, body, extraHeaders, timeoutMs, retries);
    }
  });
}

async function handleBitbucketError<T>(
  error: unknown,
  method: string,
  path: string,
  body: unknown,
  extraHeaders: Record<string, string> | undefined,
  timeoutMs: number,
  retries: number,
): Promise<T> {
  if (!(error instanceof HTTPError)) throw error;

  const status = error.response.status;

  if (status === 401) {
    if (retries > 1) {
      throw new Error(`Bitbucket auth failed after token reload: ${path}`);
    }
    return bitbucketRequest(method, path, body, extraHeaders, timeoutMs, retries + 1);
  }

  if (status === 429) {
    if (retries >= 3) {
      throw new Error(`Bitbucket rate limit exceeded after ${retries} attempts: ${path}`);
    }
    const retryAfter = parseInt(error.response.headers.get("retry-after") || "60", 10);
    const delayMs = Math.min(retryAfter * 1000, 60_000);
    logger.warn({ retryAfter, delayMs, retries, path }, "Bitbucket rate limited, retrying");
    await new Promise((r) => setTimeout(r, delayMs));
    return bitbucketRequest(method, path, body, extraHeaders, timeoutMs, retries + 1);
  }

  const text = await error.response.text().catch(() => "Unknown error");
  throw new Error(`Bitbucket API error: ${status} ${text}`);
}
