import type { LLMResponse } from "@/lib/llm/types";
import { createChildLogger } from "@/observability/logger";
import { emitEvent } from "@/observability/runtime-events";
import { AgentBoundsTracker, DEFAULT_BOUNDS } from "@/review/agent/bounds";
import { buildAgentSystemPrompt, buildAgentUserPrompt } from "@/review/agent/prompt";
import { AgentTelemetry } from "@/review/agent/telemetry";
import type {
  AgentDeps,
  AgentMessage,
  AgentMetrics,
  Tool,
  ToolCall,
  ToolCallRecord,
  ToolResult,
} from "@/review/agent/types";
import {
  parseFindingsFromText,
  parseLastDitchFindings,
  toolToDefinition,
  truncateToTokens,
  validateFindings,
} from "@/review/agent/utils";
import type { BudgetTracker } from "@/review/budget";
import type { DiffChunk } from "@/review/diff-types";
import type { ReviewComment } from "@/review/parse-response";
import type { SemaphoreContract } from "@/utils/semaphore";
import { getConfig } from "@/config";

const logger = createChildLogger({ component: "review-agent" });

export interface AgentReviewResult {
  comments: ReviewComment[];
  degraded: boolean;
  toolCalls: ToolCallRecord[];
  metrics: AgentMetrics;
}

export class ReviewAgent {
  private llm: AgentDeps["llm"];
  private db: AgentDeps["db"];
  private redis: AgentDeps["redis"];
  private platform: AgentDeps["platform"];
  private semaphore: SemaphoreContract | undefined;
  private tools: Map<string, Tool>;
  private bounds: AgentBoundsTracker;
  private telemetry: AgentTelemetry;
  private metrics: AgentMetrics;
  private budgetTracker: BudgetTracker | undefined;

  constructor(deps: AgentDeps, tools: Tool[], budgetTracker?: BudgetTracker) {
    if (!deps.llm) throw new TypeError("ReviewAgent requires llm");
    if (tools.length === 0) throw new TypeError("ReviewAgent requires at least one tool");

    this.llm = deps.llm;
    this.db = deps.db;
    this.redis = deps.redis;
    this.platform = deps.platform;
    this.semaphore = deps.semaphore;
    this.tools = new Map(tools.map((t: Tool) => [t.name, t]));
    this.bounds = new AgentBoundsTracker();
    this.telemetry = new AgentTelemetry();
    this.metrics = { inputTokens: 0, outputTokens: 0, latencyMs: 0, llmCalls: 0 };
    this.budgetTracker = budgetTracker;
  }

  async reviewChunk(
    chunk: DiffChunk,
    commitHash: string,
    repo: string
  ): Promise<AgentReviewResult> {
    logger.info({ filePath: chunk.filePath, model: this.llm.providerName }, "Agent review started");

    if (this.budgetTracker && !this.budgetTracker.isWithinBudget()) {
      logger.warn({ filePath: chunk.filePath }, "Review budget exhausted; aborting agent mode");
      return this.buildResult([], true);
    }

    const messages: AgentMessage[] = [
      { role: "system", content: buildAgentSystemPrompt(chunk, Array.from(this.tools.values())) },
      { role: "user", content: buildAgentUserPrompt(chunk) },
    ];

    while (this.bounds.canIterate()) {
      this.bounds.recordIteration();

      if (this.budgetTracker && !this.budgetTracker.isWithinBudget()) {
        logger.warn({ filePath: chunk.filePath }, "Review budget exceeded mid-iteration");
        break;
      }

      const iterationResult = await this.runAgentIteration(messages, chunk, commitHash, repo);
      if (iterationResult.done) {
        this.telemetry.markReferenced(iterationResult.findings);
        return this.buildResult(iterationResult.findings, iterationResult.degraded);
      }
    }

    logger.warn({ filePath: chunk.filePath, metrics: this.metrics }, "Agent hit bounds");
    const findings = parseLastDitchFindings(messages, chunk.filePath, chunk);
    this.telemetry.markReferenced(findings);
    return this.buildResult(findings, true);
  }

  private async runAgentIteration(
    messages: AgentMessage[],
    chunk: DiffChunk,
    commitHash: string,
    repo: string,
  ): Promise<{ done: boolean; findings: ReviewComment[]; degraded: boolean }> {
    const response = await this.callLlm(messages);
    if (!response) return { done: true, findings: [], degraded: true };

    if (!response.tool_calls?.length) {
      const findings = parseFindingsFromText(response.content, chunk.filePath, chunk);
      if (findings?.length) return { done: true, findings, degraded: false };
      messages.push({
        role: "user",
        content: "Call submit_findings or another tool. No plain text.",
      });
      return { done: false, findings: [], degraded: false };
    }

    const submitCall = response.tool_calls.find((c: ToolCall) => c.name === "submit_findings");
    if (submitCall) {
      const findings = validateFindings(submitCall, this.tools, chunk);
      logger.info({ count: findings.length }, "Agent submitted findings");
      return { done: true, findings, degraded: false };
    }

    logger.info(
      { tools: response.tool_calls.map((c: ToolCall) => c.name) },
      "Executing tool calls"
    );
    const results = await this.executeToolCalls(response.tool_calls, chunk, commitHash, repo);

    messages.push({
      role: "assistant",
      content: response.content ?? "",
      tool_calls: response.tool_calls,
    });
    for (const result of results) {
      messages.push({ role: "tool", tool_result: result });
    }

    return { done: false, findings: [], degraded: false };
  }

  private async callLlm(messages: AgentMessage[]): Promise<LLMResponse | undefined> {
    const tools = Array.from(this.tools.values()).map(toolToDefinition);
    const call = () => this.llm.chat(messages, { temperature: 0.2, maxTokens: 4096, tools, timeoutMs: getConfig().LLM_TIMEOUT_MS });
    const start = Date.now();

    const timedCall = () =>
      Promise.race([
        this.semaphore ? this.semaphore.with(call) : call(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("LLM timed out")), getConfig().LLM_TIMEOUT_MS)
        ),
      ]);

    let response: LLMResponse;
    try {
      response = await timedCall();
    } catch (err) {
      logger.error({ err: (err as Error).message }, "LLM call failed");
      return undefined;
    }

    const latency = Date.now() - start;
    const input = response.usage?.promptTokens ?? 0;
    const output = response.usage?.completionTokens ?? 0;
    this.metrics.inputTokens += input;
    this.metrics.outputTokens += output;
    this.metrics.latencyMs += latency;
    this.metrics.llmCalls++;
    this.bounds.recordTokens(input + output);
    this.bounds.recordLatency(latency);
    this.budgetTracker?.spend(input + output);
    logger.debug({ inputTokens: input, outputTokens: output, latencyMs: latency }, "LLM response");

    return response;
  }

  private async executeToolCalls(
    calls: ToolCall[],
    chunk: DiffChunk,
    commitHash: string,
    repo: string
  ): Promise<ToolResult[]> {
    const results: ToolResult[] = [];
    for (const call of calls) {
      if (!this.bounds.canCallTool(call.name)) {
        results.push({ toolCallId: call.id, content: `Error: limit reached for ${call.name}` });
        continue;
      }
      const result = await this.runTool(call, chunk, commitHash, repo);
      results.push({ toolCallId: call.id, content: result });
      this.bounds.recordToolCall(call.name);
    }
    return results;
  }

  private async runTool(
    call: ToolCall,
    chunk: DiffChunk,
    commitHash: string,
    repo: string
  ): Promise<string> {
    const tool = this.tools.get(call.name);
    if (!tool) {
      logger.warn({ tool: call.name }, "Unknown tool requested");
      return `Error: unknown tool ${call.name}`;
    }

    const parsed = tool.parameters.safeParse(call.arguments);
    if (!parsed.success) return `Error: invalid arguments. ${parsed.error.message}`;

    const ctx = {
      repo,
      commitHash,
      chunk,
      db: this.db,
      redis: this.redis,
      llm: this.llm,
      platform: this.platform,
    };
    const start = Date.now();

    try {
      const result = await tool.execute(parsed.data, ctx);
      this.telemetry.record(call, result, Date.now() - start);
      return truncateToTokens(result, DEFAULT_BOUNDS.maxToolResultTokens);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error({ tool: call.name, err: message }, "Tool execution failed");
      emitEvent({
        type: "agent_tool_used",
        metadata: { toolName: call.name, status: "error", error: message },
      });
      return `Error: ${message}`;
    }
  }

  private buildResult(comments: ReviewComment[], degraded: boolean): AgentReviewResult {
    return { comments, degraded, toolCalls: this.telemetry.calls, metrics: this.metrics };
  }
}
