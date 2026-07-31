import { createHash } from "node:crypto";
import { z } from "zod";

const ignorePayloadSchema = z.object({
  glob: z.string().min(1),
  reason: z.string().optional(),
});

const emphasizePayloadSchema = z.object({
  glob: z.string().min(1),
  pattern: z.string().min(1),
  reason: z.string().optional(),
});

const stylePayloadSchema = z.object({
  convention: z.string().min(1),
  description: z.string().min(1),
});

const scopePayloadSchema = z.object({
  pathPrefix: z.string().min(1),
  reviewDepth: z.enum(["full", "surface"]),
});

const payloadValidators: Record<"ignore" | "emphasize" | "style" | "scope", z.ZodTypeAny> = {
  ignore: ignorePayloadSchema,
  emphasize: emphasizePayloadSchema,
  style: stylePayloadSchema,
  scope: scopePayloadSchema,
};

export type RuleType = "ignore" | "emphasize" | "style" | "scope";

export interface CreateRuleInput {
  repo: string;
  ruleType: RuleType;
  payload: unknown;
  glob?: string;
  createdBy?: string;
}

function stableStringify(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    const pairs = keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`);
    return `{${pairs.join(",")}}`;
  }
  return "null";
}

export function hashPayload(payload: unknown): string {
  return createHash("sha256").update(stableStringify(payload)).digest("hex");
}

export function validatePayload(ruleType: RuleType, payload: unknown): unknown {
  const validator = payloadValidators[ruleType];
  if (!validator) {
    throw new Error(`Unknown rule_type: ${ruleType}`);
  }
  const result = validator.safeParse(payload);
  if (!result.success) {
    throw new Error(`Invalid payload for ${ruleType}: ${result.error.message}`);
  }
  return result.data;
}
