import { categorizeError } from "@/observability/error-categories";
import { stageDurationMs, stageErrorsTotal } from "@/observability/metrics";
import { emitEvent } from "@/observability/runtime-events";
import type { AsyncStageResult } from "@/utils/result";

export class StageError extends Error {
  readonly stage: string;

  constructor(stage: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StageError";
    this.stage = stage;
  }
}

export async function measureStage<T>(
  stageName: string,
  fn: () => Promise<{ ok: true; data: T } | { ok: false; error: StageError }>
): AsyncStageResult<T, StageError> {
  const start = performance.now();
  emitEvent({ type: "stage_started", stage: stageName });

  let result: { ok: true; data: T } | { ok: false; error: StageError };
  try {
    result = await fn();
  } catch (err) {
    const error =
      err instanceof StageError ? err : new StageError(stageName, (err as Error).message);
    const durationMs = Math.max(1, Math.round(performance.now() - start));
    emitEvent({
      type: "stage_completed",
      stage: stageName,
      durationMs,
      errorCategory: categorizeError(error),
    });
    stageDurationMs.observe({ stage: stageName, status: "error" }, durationMs);
    stageErrorsTotal.inc({ stage: stageName });
    return { ok: false, error };
  }

  const durationMs = Math.max(1, Math.round(performance.now() - start));

  if (!result.ok) {
    emitEvent({
      type: "stage_completed",
      stage: stageName,
      durationMs,
      errorCategory: categorizeError(result.error),
    });
    stageDurationMs.observe({ stage: stageName, status: "error" }, durationMs);
    stageErrorsTotal.inc({ stage: stageName });
  } else {
    emitEvent({
      type: "stage_completed",
      stage: stageName,
      durationMs,
      errorCategory: null,
    });
    stageDurationMs.observe({ stage: stageName, status: "success" }, durationMs);
  }

  return result;
}
