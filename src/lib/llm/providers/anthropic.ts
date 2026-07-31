import ky from "ky";
import type { ProviderRegistry } from "@/lib/llm/registry";
import type {
  LLMConfig,
  LLMMessage,
  LLMProvider,
  LLMResponse,
  ToolCall,
} from "@/lib/llm/types";
import { CircuitBreaker } from "@/utils/circuit-breaker";
import { attempt } from "@/utils/result";

interface AnthropicTextBlock {
  type: "text";
  text: string;
}

interface AnthropicToolUse {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}

interface AnthropicToolResult {
  type: "tool_result";
  tool_use_id: string;
  content: string;
}

interface AnthropicMessage {
  role: "user" | "assistant";
  content:
    | string
    | Array<AnthropicTextBlock | AnthropicToolUse | AnthropicToolResult>;
}

interface AnthropicResponse {
  id: string;
  type: "message";
  role: "assistant";
  content: Array<{ type: "text"; text: string } | AnthropicToolUse>;
  model: string;
  stop_reason: string | null;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

export class AnthropicProvider implements LLMProvider {
  private apiKey: string;
  private model: string;
  private baseUrl: string;
  private client: typeof ky;
  private breaker: CircuitBreaker;

  constructor(apiKey?: string, model?: string, baseUrl?: string) {
    this.apiKey = apiKey ?? "";
    this.model = model ?? "claude-sonnet-4-20250514";
    this.baseUrl = baseUrl ?? "https://api.anthropic.com";
    this.client = ky.create({
      headers: {
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      timeout: 60_000,
    });
    this.breaker = new CircuitBreaker("anthropic", {
      errorThresholdPercentage: 50,
      volumeThreshold: 5,
      timeout: 60_000,
      resetTimeout: 30_000,
      rollingCountTimeout: 60_000,
    });
  }

  name(): string {
    return "anthropic";
  }

  supportsTools(): boolean {
    return true;
  }

  async healthCheck(): Promise<boolean> {
    const [error, data] = await attempt(() =>
      this.client
        .post(`${this.baseUrl}/v1/messages`, {
          json: {
            model: this.model,
            messages: [{ role: "user", content: "Reply with 'ok'." }],
            max_tokens: 5,
          },
          timeout: 15_000,
        })
        .json<AnthropicResponse>(),
    );
    console.log("data?.content: ", data?.content);

    return !error && Array.isArray(data?.content) && data.content.length > 0;
  }

  async chat(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    return this.breaker.call(() => this.chatWithRetry(messages, cfg));
  }

  private async chatWithRetry(messages: LLMMessage[], cfg?: LLMConfig): Promise<LLMResponse> {
    const model = cfg?.model ?? this.model;
    const systemText = messages
      .filter((m) => m.role === "system")
      .map((m) => m.content ?? "")
      .join("\n\n");

    const anthropicMessages = this.toAnthropicMessages(
      messages.filter((m) => m.role !== "system"),
    );

    const body = this.buildAnthropicBody(model, anthropicMessages, systemText, cfg);

    const data = await this.client
      .post(`${this.baseUrl}/v1/messages`, {
        json: body,
        timeout: cfg?.timeoutMs ?? 300_000,
      })
      .json<AnthropicResponse>();

    return this.parseAnthropicResponse(data);
  }

  private buildAnthropicBody(
    model: string,
    anthropicMessages: AnthropicMessage[],
    systemText: string,
    cfg?: LLMConfig,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model,
      messages: anthropicMessages,
      max_tokens: cfg?.maxTokens ?? 4096,
      temperature: cfg?.temperature ?? 0.7,
    };

    if (systemText) body.system = systemText;

    if (cfg?.tools && cfg.tools.length > 0) {
      body.tools = cfg.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }

    return body;
  }

  private parseAnthropicResponse(data: AnthropicResponse): LLMResponse {
    const textContent = data.content.find((c) => c.type === "text") as
      | { type: "text"; text: string }
      | undefined;

    const tool_use_blocks = data.content.filter(
      (c): c is AnthropicToolUse => c.type === "tool_use",
    );

    const tool_calls: ToolCall[] | undefined =
      tool_use_blocks.length > 0
        ? tool_use_blocks.map((t) => ({
            id: t.id,
            name: t.name,
            arguments: t.input,
          }))
        : undefined;

    return {
      content: textContent?.text ?? "",
      model: data.model,
      tool_calls,
      usage: {
        promptTokens: data.usage.input_tokens,
        completionTokens: data.usage.output_tokens,
        totalTokens: data.usage.input_tokens + data.usage.output_tokens,
      },
    };
  }

  private toAnthropicMessages(messages: LLMMessage[]): AnthropicMessage[] {
    const result: AnthropicMessage[] = [];
    let lastRole: string | null = null;

    for (const msg of messages) {
      if (msg.role === "tool" && msg.tool_result) {
        lastRole = this.appendToolResult(result, lastRole, msg.tool_result);
        continue;
      }

      if (msg.role === "assistant" && msg.tool_calls) {
        lastRole = this.appendAssistantTools(result, msg);
        continue;
      }

      lastRole = this.appendTextMessage(result, lastRole, msg.role, msg.content ?? "");
    }

    return result;
  }

  private appendToolResult(
    result: AnthropicMessage[],
    lastRole: string | null,
    toolResult: { toolCallId: string; content: string },
  ): string {
    const block: AnthropicToolResult = {
      type: "tool_result",
      tool_use_id: toolResult.toolCallId,
      content: toolResult.content,
    };

    if (lastRole === "user") {
      const lastContent = result[result.length - 1].content;
      if (Array.isArray(lastContent)) {
        lastContent.push(block);
      } else {
        result[result.length - 1].content = [
          { type: "text", text: lastContent },
          block,
        ];
      }
    } else {
      result.push({ role: "user", content: [block] });
    }
    return "user";
  }

  private appendAssistantTools(
    result: AnthropicMessage[],
    msg: LLMMessage,
  ): string {
    const blocks: Array<AnthropicToolUse | { type: "text"; text: string }> =
      msg.tool_calls!.map((t) => ({
        type: "tool_use" as const,
        id: t.id,
        name: t.name,
        input: t.arguments,
      }));
    if (msg.content) {
      blocks.unshift({ type: "text", text: msg.content });
    }
    result.push({ role: "assistant", content: blocks });
    return "assistant";
  }

  private appendTextMessage(
    result: AnthropicMessage[],
    lastRole: string | null,
    role: string,
    text: string,
  ): string {
    const anthropicRole = role as "user" | "assistant";

    if (role === lastRole) {
      const lastContent = result[result.length - 1].content;
      if (typeof lastContent === "string") {
        result[result.length - 1].content += `\n\n${text}`;
      } else {
        lastContent.push({ type: "text", text });
      }
    } else {
      result.push({ role: anthropicRole, content: text });
    }
    return role;
  }
}

export function registerAnthropic(registry: ProviderRegistry): void {
  registry.register({
    name: "anthropic",
    factory: (config?: Record<string, string>) => {
      const apiKey = config?.apiKey;
      const model = config?.model;
      const baseUrl = config?.baseUrl;
      return new AnthropicProvider(apiKey, model, baseUrl);
    },
    configSchema: {
      apiKey: { required: true, env: "ANTHROPIC_API_KEY" },
      model: { required: false, env: "ANTHROPIC_MODEL" },
      baseUrl: { required: false },
    },
    description: "Anthropic Claude models (Sonnet, Opus, etc.)",
  });
}
