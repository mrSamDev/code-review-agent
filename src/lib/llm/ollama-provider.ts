import ky, { TimeoutError } from "ky";
import type { ProviderRegistry } from "@/lib/llm/registry";
import type { LLMConfig, LLMMessage, LLMProvider, LLMResponse, ToolCall } from "@/lib/llm/types";
import { CircuitBreaker } from "@/utils/circuit-breaker";
import { attempt } from "@/utils/result";

interface OllamaToolCall {
  function: {
    name: string;
    arguments?: Record<string, unknown> | string;
  };
  id?: string;
  type?: string;
}

interface OllamaResponse {
  model: string;
  created_at: string;
  message: { role: "assistant"; content: string | null; tool_calls?: OllamaToolCall[] };
  done: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider implements LLMProvider {
  private baseUrl: string;
  private defaultModel: string;
  private client: typeof ky;
  private breaker: CircuitBreaker;

  constructor(baseUrl: string, defaultModel?: string) {
    this.baseUrl = baseUrl;
    this.defaultModel = defaultModel ?? "llama3.2";
    this.client = ky.create({
      headers: { "Content-Type": "application/json" },
      timeout: 120_000,
    });
    this.breaker = new CircuitBreaker("ollama", {
      errorThresholdPercentage: 50,
      volumeThreshold: 5,
      resetTimeout: 30_000,
      rollingCountTimeout: 60_000,
    });
  }

  name(): string {
    return "ollama";
  }

  supportsTools(): boolean {
    return true;
  }

  async healthCheck(): Promise<boolean> {
    const [error, data] = await attempt(() =>
      this.client
        .post(`${this.baseUrl}/api/chat`, {
          json: {
            model: this.defaultModel,
            messages: [{ role: "user", content: "Reply with 'ok'." }],
            stream: false,
            options: { num_predict: 5 },
          },
          timeout: 15_000,
        })
        .json<OllamaResponse>(),
    );
    return !error && data?.done === true;
  }

  async chat(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    return this.breaker.call(() => this.chatWithRetry(messages, cfg));
  }

  private async chatWithRetry(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    const model = cfg?.model ?? this.defaultModel;
    const body = this.buildOllamaBody(messages, model, cfg);

    try {
      const data = await this.client
        .post(`${this.baseUrl}/api/chat`, { json: body })
        .json<OllamaResponse>();

      return this.parseOllamaResponse(data);
    } catch (error) {
      if (error instanceof TimeoutError) {
        throw new Error("LLM request timeout after 30s");
      }
      throw error;
    }
  }

  private buildOllamaBody(
    messages: LLMMessage[],
    model: string,
    cfg?: LLMConfig,
  ): Record<string, unknown> {
    const ollamaMessages = messages.map((m) => {
      if (m.role === "tool" && m.tool_result) {
        return { role: "tool" as const, content: m.tool_result.content };
      }
      if (m.role === "assistant" && m.tool_calls) {
        return {
          role: "assistant" as const,
          content: m.content ?? "",
          tool_calls: m.tool_calls.map((t) => ({
            function: { name: t.name, arguments: t.arguments },
          })),
        };
      }
      return { role: m.role, content: m.content ?? "" };
    });

    const body: Record<string, unknown> = {
      model,
      messages: ollamaMessages,
      stream: false,
      options: {
        temperature: cfg?.temperature,
        num_predict: cfg?.maxTokens,
      },
    };

    if (cfg?.tools && cfg.tools.length > 0) {
      body.tools = cfg.tools.map((t) => ({
        type: "function" as const,
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
    }

    return body;
  }

  private parseOllamaResponse(data: OllamaResponse): LLMResponse {
    const rawToolCalls = data.message?.tool_calls;
    const tool_calls: ToolCall[] | undefined = rawToolCalls
      ? rawToolCalls.map((t, i) => {
          let args: Record<string, unknown> = {};
          if (t.function.arguments) {
            if (typeof t.function.arguments === "string") {
              try {
                args = JSON.parse(t.function.arguments);
              } catch {}
            } else {
              args = t.function.arguments;
            }
          }
          return {
            id: t.id ?? `ollama-${i}`,
            name: t.function.name,
            arguments: args,
          };
        })
      : undefined;

    return {
      content: data.message.content ?? "",
      model: data.model,
      tool_calls,
      usage: {
        promptTokens: data.prompt_eval_count ?? 0,
        completionTokens: data.eval_count ?? 0,
        totalTokens: (data.prompt_eval_count ?? 0) + (data.eval_count ?? 0),
      },
    };
  }
}

export function registerOllama(registry: ProviderRegistry): void {
  registry.register({
    name: "ollama",
    factory: (config?: Record<string, string>) => {
      const { url, model } = resolveOllamaConfig(config);
      return new OllamaProvider(url, model);
    },
    configSchema: {
      url: { required: false, env: "OLLAMA_URL" },
    },
    description: "Local Ollama inference server",
  });
}

function resolveOllamaConfig(config?: Record<string, string>): { url: string; model: string | undefined } {
  const url = config?.ollamaUrl ?? config?.url ?? config?.OLLAMA_URL ?? "http://localhost:11434";
  const model = config?.model ?? config?.LLM_MODEL;
  return { url, model };
}
