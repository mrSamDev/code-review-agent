export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  toolCallId: string;
  content: string;
}

export interface LLMMessage {
  role: "user" | "assistant" | "system" | "tool";
  content?: string;
  tool_calls?: ToolCall[];
  tool_result?: ToolResult;
}

export interface LLMResponse {
  content: string;
  model: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  tool_calls?: ToolCall[];
}

export interface LLMConfig {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  timeoutMs?: number;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LLMProvider {
  chat(messages: LLMMessage[], config?: LLMConfig): Promise<LLMResponse>;
  supportsTools(): boolean;
  healthCheck(): Promise<boolean>;
  name(): string;
}

export type ProviderName = "ollama" | "anthropic" | "openai" | "azure" | "groq";
