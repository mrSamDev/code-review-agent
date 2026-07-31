import ky from "ky";
import type { ProviderRegistry } from "@/lib/llm/registry";
import type {
  LLMConfig,
  LLMMessage,
  LLMProvider,
  LLMResponse,
} from "@/lib/llm/types";
import { CircuitBreaker } from "@/utils/circuit-breaker";
import { attempt } from "@/utils/result";

interface GroqChatCompletion {
  id: string;
  choices: Array<{
    message: { role: string; content: string };
    finish_reason: string;
  }>;
  model: string;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

const MAX_RETRIES = 3;

export class GroqProvider implements LLMProvider {
  private baseUrl: string;
  private apiKey: string;
  private model: string;
  private client: typeof ky;
  private breaker: CircuitBreaker;

  constructor(apiKey?: string, model?: string, baseUrl?: string) {
    this.baseUrl = baseUrl ?? "https://api.groq.com/openai/v1";
    this.apiKey = apiKey ?? "";
    this.model = model ?? "openai/gpt-oss-120b";
    this.client = ky.create({
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: 60_000,
    });
    this.breaker = new CircuitBreaker("groq", {
      errorThresholdPercentage: 50,
      volumeThreshold: 5,
      resetTimeout: 30_000,
      rollingCountTimeout: 60_000,
    });
  }

  name(): string {
    return "groq";
  }

  supportsTools(): boolean {
    return false;
  }

  async healthCheck(): Promise<boolean> {
    const [error, data] = await attempt(() =>
      this.client
        .post(`${this.baseUrl}/chat/completions`, {
          json: {
            model: this.model,
            messages: [{ role: "user", content: "Reply with 'ok'." }],
            max_tokens: 5,
          },
          timeout: 15_000,
        })
        .json<GroqChatCompletion>(),
    );
    return !error && (data?.choices?.length ?? 0) > 0;
  }

  async chat(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    return this.breaker.call(() => this.chatWithRetry(messages, cfg));
  }

  private async chatWithRetry(
    messages: LLMMessage[],
    cfg?: LLMConfig,
  ): Promise<LLMResponse> {
    const model = cfg?.model ?? this.model;
    const temperature = cfg?.temperature;
    const maxTokens = cfg?.maxTokens ?? 8192;
    const timeoutMs = cfg?.timeoutMs;
    let lastError: unknown;

    for (let i = 0; i <= MAX_RETRIES; i++) {
      try {
        const data = await this.client
          .post(`${this.baseUrl}/chat/completions`, {
            json: { model, messages, temperature, max_tokens: maxTokens },
            timeout: timeoutMs,
          })
          .json<GroqChatCompletion>();

        return this.toLlmResponse(data);
      } catch (err) {
        if (i === MAX_RETRIES) throw err;
        if (!isRateLimit(err)) throw err;
        lastError = err;
        const delayMs = extractRetryAfter(err) ?? 2 ** i * 1000;
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
    throw lastError;
  }

  private toLlmResponse(data: GroqChatCompletion): LLMResponse {
    const choice = data.choices[0];
    return {
      content: choice?.message?.content ?? "",
      model: data.model,
      usage: data.usage
        ? {
            promptTokens: data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
          }
        : undefined,
    };
  }
}

function isRateLimit(err: unknown): boolean {
  const msg = (err as Error).message ?? "";
  return /\b429\b/.test(msg) || /Too Many Requests/i.test(msg);
}

function extractRetryAfter(err: unknown): number | undefined {
  const headers = (err as { response?: { headers?: Record<string, string> } })
    ?.response?.headers;
  const value =
    headers?.["retry-after"] ?? headers?.["x-ratelimit-reset-requests"];
  if (!value) return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

export function registerGroq(registry: ProviderRegistry): void {
  registry.register({
    name: "groq",
    factory: (config?: Record<string, string>) => {
      const apiKey = config?.apiKey;
      const model = config?.model;
      const baseUrl = config?.baseUrl;
      return new GroqProvider(apiKey, model, baseUrl);
    },
    configSchema: {
      apiKey: { required: true, env: "GROQ_API_KEY" },
      model: { required: false, env: "GROQ_MODEL" },
      baseUrl: { required: false },
    },
    description: "Groq LPU inference (Llama, Mixtral, etc.)",
  });
}
