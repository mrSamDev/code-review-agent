import { githubClient } from "@/api/github/client";
import { createChildLogger } from "@/observability/logger";

const logger = createChildLogger({ component: "github-paginate" });

function parseLinkHeader(link: string | null): { next?: string } {
  if (!link) return {};
  const parts = link.split(",");
  for (const part of parts) {
    const match = part.match(/<(.+?)>;\s*rel="next"/);
    if (match) return { next: match[1] };
  }
  return {};
}

export async function paginate<T>(url: string, maxPages = 5): Promise<T[]> {
  const results: T[] = [];
  let page = 1;
  let nextUrl: string | null = url;

  while (nextUrl && page <= maxPages) {
    // Strip the base URL from absolute Link-header URLs so the client prefix isn't doubled.
    const path = nextUrl.startsWith("https://api.github.com")
      ? nextUrl.slice("https://api.github.com".length)
      : nextUrl;
    const res = await githubClient.get(path, {
      timeout: 30_000,
    });

    const body = (await res.json()) as T[];
    if (Array.isArray(body)) results.push(...body);

    const link = res.headers.get("link");
    const links = parseLinkHeader(link);
    nextUrl = links.next ?? null;
    page++;
  }

  if (page > maxPages) {
    logger.warn({ url, maxPages }, "Pagination truncated");
  }

  return results;
}
