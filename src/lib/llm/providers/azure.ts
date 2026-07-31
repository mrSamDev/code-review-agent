import ky from "ky";
import type { ProviderRegistry } from "@/lib/llm/registry";
import type { LLMConfig, LLMMessage, LLMProvider, LLMResponse } from "@/lib/llm/types";
import { attempt } from "@/utils/result";

interface AzureChatCompletion {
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

export class AzureProvider implements LLMProvider {
  private endpoint: string;
  private apiKey: string;
  private deployment: string;
  private client: typeof ky;

  constructor(endpoint?: string, apiKey?: string, deployment?: string) {
    this.endpoint = endpoint ?? "";
    this.apiKey = apiKey ?? "";
    this.deployment = deployment ?? "gpt-4";
    this.client = ky.create({
      headers: {
        "api-key": this.apiKey,
        "Content-Type": "application/json",
      },
      timeout: 60_000,
    });
  }

  name(): string {
    return "azure";
  }

  supportsTools(): boolean {
    return false;
  }

  async healthCheck(): Promise<boolean> {
    const [error, data] = await attempt(() =>
      this.client
        .post(
          `${this.endpoint}/openai/deployments/${this.deployment}/chat/completions?api-version=2024-02-15-preview`,
          {
            json: {
              messages: [{ role: "user", content: "Reply with 'ok'." }],
              max_tokens: 5,
            },
            timeout: 15_000,
          },
        )
        .json<AzureChatCompletion>(),
    );
    return !error && (data?.choices?.length ?? 0) > 0;
  }

  async chat(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    const model = cfg?.model ?? this.deployment;

    const data = await this.client
      .post(
        `${this.endpoint}/openai/deployments/${model}/chat/completions?api-version=2024-02-15-preview`,
        {
          json: {
            messages,
            temperature: cfg?.temperature,
            max_tokens: cfg?.maxTokens,
          },
          timeout: cfg?.timeoutMs,
        }
      )
      .json<AzureChatCompletion>();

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

export function registerAzure(registry: ProviderRegistry): void {
  registry.register({
    name: "azure",
    factory: (config?: Record<string, string>) => {
      const endpoint = config?.endpoint;
      const apiKey = config?.apiKey;
      const deployment = config?.deployment;
      return new AzureProvider(endpoint, apiKey, deployment);
    },
    configSchema: {
      endpoint: { required: true, env: "AZURE_OPENAI_ENDPOINT" },
      apiKey: { required: true, env: "AZURE_OPENAI_API_KEY" },
      deployment: { required: false, env: "AZURE_OPENAI_DEPLOYMENT" },
    },
    description: "Azure OpenAI Service",
  });
}
