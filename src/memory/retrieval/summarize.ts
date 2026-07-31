// Ephemeral summarization utilities
// Pattern formatting for prompt context

export interface EphemeralPattern {
  findings: Array<{
    id: string;
    filePath: string;
    message: string;
    category: string;
    severity: string;
  }>;
  representative: {
    id: string;
    filePath: string;
    message: string;
  };
  occurrenceCount: number;
  resolutionRate: number;
  summary?: string;
}

export function formatPatternsForContext(patterns: EphemeralPattern[]): string {
  const lines: string[] = [];

  for (const pattern of patterns) {
    if (pattern.summary) {
      lines.push(
        `📊 Pattern (${pattern.occurrenceCount} occurrences, ${Math.round(pattern.resolutionRate * 100)}% resolved):`
      );
      lines.push(`   ${pattern.summary}`);
      lines.push(
        `   Representative: ${pattern.representative.filePath} - ${pattern.representative.message}`
      );
    } else {
      lines.push(`📍 Issue (${pattern.occurrenceCount}x): ${pattern.representative.message}`);
      lines.push(`   Location: ${pattern.representative.filePath}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
