import { z } from "zod";
import type { Tool } from "@/review/agent/types";
import { filterFindings } from "@/review/agent/utils";
import { type ReviewComment, ReviewCommentSchema } from "@/review/parse-response";

export const submitFindingsTool: Tool = {
  name: "submit_findings",
  description:
    "Submit your final review findings as a JSON array. " +
    "This ends the review loop. All findings must map to added (+) lines only.",
  parameters: z.object({
    findings: z.array(ReviewCommentSchema).describe("Array of review findings"),
  }),

  async execute(args, ctx) {
    const { findings } = args as { findings: ReviewComment[] };
    const valid = filterFindings(findings, ctx.chunk);
    const dropped = findings.length - valid.length;

    if (dropped > 0) {
      return `Accepted ${valid.length} findings. Dropped ${dropped} findings (low confidence, unverifiable evidence, or non-added lines).`;
    }

    return `Accepted ${valid.length} findings.`;
  },
};
