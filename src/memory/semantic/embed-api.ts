import { createHash } from "node:crypto";
import ky from "ky";
import { getConfig } from "@/config";
import { getLogger } from "@/observability/logger";
import { CircuitBreaker } from "@/utils/circuit-breaker";

const OLLAMA_EMBED_ENDPOINT = "/api/embed";
const MAX_EMBED_LENGTH = 4000;
const _logger = getLogger();

const embedBreaker = new CircuitBreaker("embed", {
  errorThresholdPercentage: 50,
  volumeThreshold: 5,
  resetTimeout: 30_000,
  rollingCountTimeout: 60_000,
});

export function normalizeForEmbedding(text: string): string {
  const normalized = text.trim().replace(/\s+/g, " ");
  return normalized.length > MAX_EMBED_LENGTH ? normalized.slice(0, MAX_EMBED_LENGTH) : normalized;
}

export function contentHash(text: string): string {
  const normalized = normalizeForEmbedding(text);
  return createHash("sha256").update(normalized).digest("hex");
}

function embedClient(baseUrl: string, timeoutMs: number, apiKey?: string) {
  return ky.create({
    prefix: baseUrl,
    timeout: timeoutMs,
    ...(apiKey ? { headers: { Authorization: `Bearer ${apiKey}` } } : {}),
  });
}

/**
 * Single text embedding via Ollama.
 * No filesystem cache — rely on in-memory LRU (embeddings.ts) and Redis/DB layers.
 */
export async function callOllama(
  text: string,
  model?: string,
  timeoutMs: number = 30_000
): Promise<number[]> {
  const cfg = getConfig();
  const resolvedModel = model ?? cfg.CURRENT_EMBEDDING_MODEL;

  return embedBreaker.call(async () => {
    const client = embedClient(cfg.OLLAMA_URL, timeoutMs, cfg.OLLAMA_API_KEY);
    const result = await client
      .post(OLLAMA_EMBED_ENDPOINT, {
        json: { model: resolvedModel, input: normalizeForEmbedding(text) },
      })
      .json<{ embeddings?: number[][] }>();

    if (!result.embeddings || result.embeddings.length === 0) {
      throw new Error("Ollama returned empty embeddings for single input");
    }

    return result.embeddings[0];
  });
}

export async function callOllamaBatch(
  texts: string[],
  model?: string,
  timeoutMs: number = 30_000
): Promise<number[][]> {
  const cfg = getConfig();
  const resolvedModel = model ?? cfg.CURRENT_EMBEDDING_MODEL;
  return embedBreaker.call(async () => {
    const client = embedClient(cfg.OLLAMA_URL, timeoutMs, cfg.OLLAMA_API_KEY);
    const result = await client
      .post(OLLAMA_EMBED_ENDPOINT, {
        json: { model: resolvedModel, input: texts.map(normalizeForEmbedding) },
      })
      .json<{ embeddings?: number[][] }>();

    return result.embeddings || [];
  });
}

export function averageVectors(embeddings: number[][]): number[] {
  const valid = embeddings.filter((v) => v && v.length > 0);
  if (valid.length === 0) return [];
  const dim = valid[0].length;
  const sum = new Array(dim).fill(0);

  for (const vec of valid) {
    if (vec.length !== dim) continue;
    for (let i = 0; i < dim; i++) {
      sum[i] += vec[i];
    }
  }

  return sum.map((s) => s / valid.length);
}
