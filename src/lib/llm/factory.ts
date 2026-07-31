import type { Config } from "@/config";
import { LLMClient } from "@/lib/llm/client";
import { OllamaProvider } from "@/lib/llm/ollama-provider";
import { AnthropicProvider } from "@/lib/llm/providers/anthropic";
import { AzureProvider } from "@/lib/llm/providers/azure";
import { GroqProvider } from "@/lib/llm/providers/groq";
import { OpenAIProvider } from "@/lib/llm/providers/openai";
import { FailoverProvider } from "@/lib/llm/failover-provider";
import type { LLMProvider } from "@/lib/llm/types";

export function createFallbackLlm(config: Config): LLMClient | undefined {
  if (!config.GROQ_API_KEY || config.PROVIDER === "groq") return undefined;
  return LLMClient.fromProvider(new GroqProvider(config.GROQ_API_KEY, config.GROQ_MODEL));
}

export function createProvider(config: Config): LLMProvider {
  const primary = createSingleProvider(config, config.PROVIDER);

  if (config.FALLBACK_PROVIDER && !config.DISABLE_FAILOVER_MUTEX) {
    const fallback = createSingleProvider(config, config.FALLBACK_PROVIDER);
    return new FailoverProvider({ primary, fallback });
  }

  return primary;
}

function createSingleProvider(config: Config, provider: string): LLMProvider {
  switch (provider) {
    case "ollama":
      return new OllamaProvider(config.OLLAMA_URL, config.LLM_MODEL);
    case "anthropic":
      return new AnthropicProvider(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL);
    case "openai":
      return new OpenAIProvider(undefined, config.OPENAI_API_KEY, config.OPENAI_MODEL);
    case "groq":
      return new GroqProvider(config.GROQ_API_KEY, config.GROQ_MODEL);
    case "azure":
      return new AzureProvider(
        config.AZURE_OPENAI_ENDPOINT,
        config.AZURE_OPENAI_API_KEY,
        config.AZURE_OPENAI_DEPLOYMENT
      );
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}
