import ky from "ky";
import type { ProviderRegistry } from "@/lib/llm/registry";
import type { LLMConfig, LLMMessage, LLMProvider, LLMResponse, ToolCall } from "@/lib/llm/types";
import { CircuitBreaker } from "@/utils/circuit-breaker";
import { attempt } from "@/utils/result";

interface OpenAIToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

interface OpenAIChatCompletion {
  id: string;
  choices: Array<{
    message: {
      role: string;
      content: string | null;
      tool_calls?: OpenAIToolCall[];
    };
    finish_reason: string;
  }>;
  model: string;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export class OpenAIProvider implements LLMProvider {
  private baseUrl: string;
  private apiKey: string;
  private model: string;
  private client: typeof ky;
  private breaker: CircuitBreaker;

  constructor(baseUrl?: string, apiKey?: string, model?: string) {
    this.baseUrl = baseUrl ?? "https://api.openai.com/v1";
    this.apiKey = apiKey ?? "";
    this.model = model ?? "gpt-4o-mini";
    this.client = ky.create({
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: 60_000,
    });
    this.breaker = new CircuitBreaker("openai", {
      errorThresholdPercentage: 50,
      volumeThreshold: 5,
      resetTimeout: 30_000,
      rollingCountTimeout: 60_000,
    });
  }

  name(): string {
    return "openai";
  }

  supportsTools(): boolean {
    return true;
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
        .json<OpenAIChatCompletion>(),
    );
    return !error && (data?.choices?.length ?? 0) > 0;
  }

  async chat(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    return this.breaker.call(() => this.chatWithRetry(messages, cfg));
  }

  private async chatWithRetry(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    const model = cfg?.model ?? this.model;
    const body = this.buildOpenAiBody(messages, model, cfg);

    const data = await this.client
      .post(`${this.baseUrl}/chat/completions`, { json: body, timeout: cfg?.timeoutMs })
      .json<OpenAIChatCompletion>();

    return this.parseOpenAiResponse(data);
  }

  private buildOpenAiBody(
    messages: LLMMessage[],
    model: string,
    cfg?: LLMConfig,
  ): Record<string, unknown> {
    const openaiMessages = messages.map((m) => {
      if (m.role === "tool" && m.tool_result) {
        return {
          role: "tool" as const,
          tool_call_id: m.tool_result.toolCallId,
          content: m.tool_result.content,
        };
      }
      if (m.role === "assistant" && m.tool_calls) {
        return {
          role: "assistant" as const,
          content: m.content ?? "",
          tool_calls: m.tool_calls.map((t) => ({
            id: t.id,
            type: "function" as const,
            function: {
              name: t.name,
              arguments: JSON.stringify(t.arguments),
            },
          })),
        };
      }
      return { role: m.role, content: m.content ?? "" };
    });

    const body: Record<string, unknown> = {
      model,
      messages: openaiMessages,
      temperature: cfg?.temperature,
      max_tokens: cfg?.maxTokens,
    };

    if (cfg?.tools && cfg.tools.length > 0) {
      body.tools = cfg.tools.map((t) => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    return body;
  }

  private parseOpenAiResponse(data: OpenAIChatCompletion): LLMResponse {
    const choice = data.choices[0];
    const rawToolCalls = choice?.message?.tool_calls;
    const tool_calls: ToolCall[] | undefined = rawToolCalls
      ? rawToolCalls.map((t) => ({
          id: t.id,
          name: t.function.name,
          arguments: JSON.parse(t.function.arguments) as Record<string, unknown>,
        }))
      : undefined;

    return {
      content: choice?.message?.content ?? "",
      model: data.model,
      tool_calls,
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

export function registerOpenAI(registry: ProviderRegistry): void {
  registry.register({
    name: "openai",
    factory: (config?: Record<string, string>) => {
      const baseUrl = config?.baseUrl;
      const apiKey = config?.apiKey;
      const model = config?.model;
      return new OpenAIProvider(baseUrl, apiKey, model);
    },
    configSchema: {
      apiKey: { required: true, env: "OPENAI_API_KEY" },
      baseUrl: { required: false },
      model: { required: false, env: "OPENAI_MODEL" },
    },
    description: "OpenAI API (GPT-4, GPT-4o, etc.)",
  });
}
