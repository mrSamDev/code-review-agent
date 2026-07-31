import type {
  LLMConfig,
  LLMMessage,
  LLMProvider,
  LLMResponse,
  ProviderName,
} from "@/lib/llm/types";

export class LLMClient {
  private provider: LLMProvider;

  constructor(provider: LLMProvider) {
    this.provider = provider;
  }

  setProvider(provider: LLMProvider): void {
    this.provider = provider;
  }

  static fromProvider(provider: LLMProvider): LLMClient {
    return new LLMClient(provider);
  }

  async healthCheck(): Promise<boolean> {
    return this.provider.healthCheck();
  }

  async chat(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    return this.provider.chat(messages, cfg);
  }

  supportsTools(): boolean {
    return this.provider.supportsTools();
  }

  async complete(prompt: string, cfg?: LLMConfig): Promise<string> {
    const response = await this.chat([{ role: "user", content: prompt }], cfg);
    return response.content;
  }

  get providerName(): string {
    return this.provider.name();
  }
}

export type { LLMConfig, LLMMessage, LLMResponse, ProviderName };
