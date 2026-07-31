export function formatCommentBody(comment: {
  severity: "error" | "warning" | "suggestion";
  confidence: "high" | "medium" | "low";
  patternType: string;
  evidence: string;
  comment: string;
}): string {
  return `**${comment.patternType.replace(/_/g, " ")}** [${comment.severity}, ${comment.confidence} confidence]

**Evidence:** ${comment.evidence}

${comment.comment}`;
}
