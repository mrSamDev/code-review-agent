# LLM Provider System

## Adding a New Provider

No need to edit factory.ts. Just:

1. Create `src/lib/llm/providers/<name>.ts`:

```typescript
import type { LLMProvider } from "../types.ts";
import type { ProviderRegistry } from "../registry.ts";

export class MyProvider implements LLMProvider {
  constructor(private apiKey: string) {}
  
  name(): string { return "myprovider"; }
  async healthCheck(): Promise<boolean> { /* ... */ }
  async chat(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> { /* ... */ }
}

export function registerMyProvider(registry: ProviderRegistry): void {
  registry.register({
    name: "myprovider",
    factory: (config) => new MyProvider(config?.apiKey ?? ""),
    configSchema: {
      apiKey: { required: true, env: "MYPROVIDER_API_KEY" },
    },
    description: "My custom LLM provider",
  });
}
```

2. Register in `src/lib/llm/factory.ts`:

```typescript
import { registerMyProvider } from "./providers/myprovider.ts";
registerMyProvider(globalRegistry);
```

3. Set env vars:
```bash
LLM_PROVIDER=myprovider
MYPROVIDER_API_KEY=sk-xxx
```

## Available Providers

- `ollama` - Local Ollama server
- `openai` - OpenAI API (GPT-4, GPT-4o)
- `anthropic` - Anthropic Claude
- `azure` - Azure OpenAI Service

## Runtime Provider Selection

```bash
# Use Anthropic for all reviews
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-xxx

# Use Azure
LLM_PROVIDER=azure
AZURE_OPENAI_ENDPOINT=https://xxx.openai.azure.com
AZURE_OPENAI_API_KEY=xxx
AZURE_OPENAI_DEPLOYMENT=gpt-4
```

## Programmatic Usage

```typescript
import { createProviderFactory } from "./lib/llm/factory.ts";

const factory = createProviderFactory("ollama", { ollamaUrl: "http://localhost:11434" });

// List available
console.log(factory.listAvailable()); // ["ollama", "openai", "anthropic", "azure"]

// Create specific provider
const anthropic = factory.create("anthropic", { apiKey: "sk-ant-xxx" });
const response = await anthropic.chat([{ role: "user", content: "Hello" }]);
```

## Configuration Schema

Each provider declares its required config:

```typescript
const registration = globalRegistry.get("anthropic");
console.log(registration?.configSchema);
// {
//   apiKey: { required: true, env: "ANTHROPIC_API_KEY" },
//   model: { required: false, env: "ANTHROPIC_MODEL" },
//   baseUrl: { required: false }
// }
```
