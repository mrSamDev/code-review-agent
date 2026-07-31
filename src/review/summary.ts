import type { ReviewComment } from "@/review/parse-response";

function buildHeader(errors: ReviewComment[]): string {
  return errors.length > 0 ? "## Code review, with notes" : "## Code review";
}

function buildFilteredNote(lowConfidenceFiltered: number): string {
  return lowConfidenceFiltered > 0
    ? ` (${lowConfidenceFiltered} low-confidence findings dropped)`
    : "";
}

function buildCounts(errors: ReviewComment[], warnings: ReviewComment[], suggestions: ReviewComment[]): string | null {
  const parts = [
    errors.length > 0 ? `**${errors.length} error${errors.length > 1 ? "s" : ""}**` : null,
    warnings.length > 0 ? `**${warnings.length} warning${warnings.length > 1 ? "s" : ""}**` : null,
    suggestions.length > 0
      ? `**${suggestions.length} suggestion${suggestions.length > 1 ? "s" : ""}**`
      : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : null;
}

function groupCommentsByFile(comments: ReviewComment[]): Map<string, ReviewComment[]> {
  const byFile = new Map<string, ReviewComment[]>();
  for (const comment of comments) {
    const existing = byFile.get(comment.filePath) || [];
    existing.push(comment);
    byFile.set(comment.filePath, existing);
  }
  return byFile;
}

function buildFileDetails(byFile: Map<string, ReviewComment[]>): string[] {
  const details: string[] = ["\n---\n", "**Findings by file:**", ""];

  for (const [filePath, fileComments] of byFile) {
    details.push(`### ${filePath}`);
    for (const comment of fileComments) {
      details.push(
        `- **Line ${comment.lineNumber}** [${comment.severity}] ${comment.patternType.replace(/_/g, " ")}\n  ${comment.comment}`
      );
    }
    details.push("");
  }

  return details;
}

export function buildSummaryComment(
  comments: ReviewComment[],
  totalFound: number,
  totalFiles: number
): string {
  const errors = comments.filter((c) => c.severity === "error");
  const warnings = comments.filter((c) => c.severity === "warning");
  const suggestions = comments.filter((c) => c.severity === "suggestion");
  const lowConfidenceFiltered = totalFound - comments.length;

  const header = buildHeader(errors);
  const filteredNote = buildFilteredNote(lowConfidenceFiltered);
  const counts = buildCounts(errors, warnings, suggestions);

  const summary = [
    header,
    "",
    `Reviewed ${totalFiles} file${totalFiles !== 1 ? "s" : ""}. Found ${comments.length} thing${comments.length !== 1 ? "s" : ""} worth flagging${filteredNote}.`,
    counts ? `\n${counts}` : null,
  ]
    .filter((l): l is string => l !== null)
    .join("\n");

  if (comments.length === 0) {
    return `${summary}\n\nNothing to flag. Ship it.`;
  }

  const byFile = groupCommentsByFile(comments);
  const details = buildFileDetails(byFile);

  return [summary, ...details].join("\n");
}

export function emptySummaryComment(): string {
  return "## Code review\n\nNo reviewable changes in this diff.";
}
