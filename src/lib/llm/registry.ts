import type { LLMProvider } from "@/lib/llm/types";

export interface ProviderRegistration {
  name: string;
  factory: (config?: Record<string, string>) => LLMProvider;
  configSchema?: Record<string, { required: boolean; env?: string }>;
  description?: string;
}

export class ProviderRegistry {
  private providers: Map<string, ProviderRegistration> = new Map();

  register(registration: ProviderRegistration): void {
    this.providers.set(registration.name, registration);
  }

  get(name: string): ProviderRegistration | undefined {
    return this.providers.get(name);
  }

  list(): string[] {
    return Array.from(this.providers.keys());
  }
}

export const globalRegistry = new ProviderRegistry();
