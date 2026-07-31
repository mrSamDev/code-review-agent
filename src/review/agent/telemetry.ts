import { emitEvent } from "@/observability/runtime-events";
import type { ToolCall, ToolCallRecord } from "@/review/agent/types";
import { countTokens, markReferencedCalls } from "@/review/agent/utils";
import type { ReviewComment } from "@/review/parse-response";

export class AgentTelemetry {
  calls: ToolCallRecord[] = [];
  private startTime = Date.now();

  record(call: ToolCall, result: string, latencyMs: number): void {
    const record: ToolCallRecord = {
      toolName: call.name,
      callId: call.id,
      resultBytes: result.length,
      resultTokens: countTokens(result),
      wasReferenced: false,
      latencyMs,
      args: call.arguments,
    };
    this.calls.push(record);

    emitEvent({
      type: "agent_tool_used",
      metadata: {
        toolName: record.toolName,
        callId: record.callId,
        resultBytes: record.resultBytes,
        resultTokens: record.resultTokens,
        wasReferenced: record.wasReferenced,
        latencyMs: record.latencyMs,
      },
    });
  }

  markReferenced(findings: ReviewComment[]): void {
    markReferencedCalls(this.calls, findings);
  }

  getDurationMs(): number {
    return Date.now() - this.startTime;
  }
}
