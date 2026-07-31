import { z } from "zod";

import { StageError } from "@/review/stage";
import { attempt } from "@/utils/result";

export function normalizeFilePath(filePath: string): string {
  return filePath.trim().replace(/^[ab]\//, "");
}

const ReviewCommentSchema = z.object({
  filePath: z.string().transform(normalizeFilePath),
  lineNumber: z.number(),
  severity: z.enum(["error", "warning", "suggestion"]),
  confidence: z.enum(["high", "medium", "low"]),
  patternType: z.string(),
  evidence: z.string(),
  comment: z.string(),
});

export type ReviewComment = z.infer<typeof ReviewCommentSchema>;
export { ReviewCommentSchema };

type ParseResult =
  | { ok: true; comments: ReviewComment[] }
  | { ok: false; error: StageError; cleaned: string };

export type { ParseResult };

export function stripFences(raw: string): string {
  const noFences = raw
    .replace(/```(?:json)?\s*\n?/gi, "")
    .replace(/\n?```/g, "")
    .trim();

  const array = noFences.match(/\[[\s\S]*\]/);
  if (array) return array[0].trim();

  return noFences;
}

function recoverPartialArray(text: string): unknown[] | null {
  const items: unknown[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start !== -1) {
        const [err, obj] = attempt(() => JSON.parse(text.slice(start, i + 1)) as unknown);
        if (!err) items.push(obj);
        start = -1;
      }
    }
  }
  return items.length > 0 ? items : null;
}

export function parseResponse(raw: string, filePath: string): ParseResult {
  const cleaned = stripFences(raw);

  if (!cleaned) {
    return { ok: true, comments: [] };
  }

  const [parseError, parsed] = attempt(() => JSON.parse(cleaned) as unknown);
  if (parseError) {
    const recovered = recoverPartialArray(cleaned);
    if (recovered !== null) {
      const result = z.array(ReviewCommentSchema).safeParse(recovered);
      if (result.success && result.data.length > 0) {
        return { ok: true, comments: result.data };
      }
    }
    return {
      ok: false,
      error: new StageError("reviewChunk", `Non-JSON response for ${filePath}`),
      cleaned,
    };
  }

  const result = z.array(ReviewCommentSchema).safeParse(parsed);
  if (!result.success) {
    return {
      ok: false,
      error: new StageError("reviewChunk", `Invalid response shape for ${filePath}`),
      cleaned,
    };
  }

  return { ok: true, comments: result.data };
}
