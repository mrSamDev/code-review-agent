import type { DiffChunk } from "@/review/diff-types";
import { FEW_SHOT_EXAMPLES } from "@/review/prompts/examples";
import { LANGUAGE_RULES } from "@/review/prompts/language-rules";
import { PATTERN_TYPES } from "@/review/prompts/pattern-types";

function isDiffFormat(raw: string): boolean {
  return /^[+-]/m.test(raw);
}

function buildContextSection(chunk: DiffChunk, memoryContext?: string, rulesText?: string): string {
  const hasDiffMarkers = isDiffFormat(chunk.raw);
  const diffFormatNote = hasDiffMarkers
    ? `Unified diff format.
       - Lines starting with + are additions — review these.
       - Lines starting with - are deletions — do NOT flag these (code is being removed).
       - Lines with no prefix are unchanged context — use for understanding only.`
    : `Full file content (no diff markers).
       Review every line as if it is newly written code being introduced to production.
       Do not skip any line.`;

  let section = `
  <context>
    <file_path>${chunk.filePath}</file_path>
    <file_type>${chunk.fileType}</file_type>
    <diff_format>${diffFormatNote}</diff_format>
  </context>`;

  if (memoryContext) {
    section += `\n\n  <memory_context>\n    ${memoryContext.replace(/\n/g, "\n    ")}\n  </memory_context>`;
  }
  if (rulesText) {
    section += `\n\n  <repo_rules>\n    ${rulesText.replace(/\n/g, "\n    ")}\n  </repo_rules>`;
  }

  return section;
}

function buildRoleSection(hasDiffMarkers: boolean): string {
  const reviewScope = hasDiffMarkers
    ? `Review the added (+) lines. Use surrounding context lines to understand intent,
       but only raise findings against code that is being introduced (+ lines).`
    : `Review the entire file. Every line is in scope.
       If the file has many issues, report all of them — do not cap findings arbitrarily.
       A file with 20 real issues should produce 20 findings.`;

  return `
  <role>
    You are a senior software architect conducting a thorough security and correctness review.
    ${reviewScope}
    Flag real bugs, security vulnerabilities, and architectural issues.
    Do not flag style preferences, naming conventions, or formatting.
    Do not suppress findings due to uncertainty about severity — if it is a real issue, report it.
    If a file is clearly problematic, returning 10–20+ findings is expected and correct.
  </role>`;
}

function buildInstructionsSection(chunk: DiffChunk): string {
  const rules = LANGUAGE_RULES[chunk.fileType] ?? LANGUAGE_RULES.default;
  const patternList = PATTERN_TYPES.join(" | ");

  return `
  <language_guidance>
    ${rules}
  </language_guidance>

  <universal_security_checks>
    Regardless of language, always check:
    - Injection: user-controlled input flowing into queries, shell commands, or HTML renders
    - Authentication/authorisation gaps on sensitive operations
    - Hardcoded secrets, API keys, or tokens
    - Sensitive data (PII, credentials) logged or returned to callers
    - Input passed to file-system operations without path normalisation
    - Dependencies imported from unvalidated or deprecated sources
  </universal_security_checks>

  <false_positive_guardrails>
    Do NOT flag these patterns unless specific conditions are met:

    <guardrail pattern="race_condition">
      Only flag if BOTH conditions are true:
      1. Concurrent execution exists (parallel promises, shared event handlers, multiple requests)
      2. Shared mutable state can be modified without synchronization
      Do NOT flag for single-threaded sequential code.
    </guardrail>

    <guardrail pattern="memory_leak">
      Only flag if:
      1. A resource is allocated (event listener, timer, connection, subscription)
      2. There is no corresponding cleanup in componentWillUnmount, finally block, or teardown
      Do NOT flag for short-lived objects or properly scoped resources.
    </guardrail>

    <guardrail pattern="unhandled_promise_rejection">
      Only flag if:
      1. A promise-returning function is called without await or .catch()
      2. The rejection would cause observable incorrect behavior or silent failure
      Do NOT flag for fire-and-forget patterns where failure is acceptable (analytics, logging).
    </guardrail>

    <guardrail pattern="sql_injection">
      Only flag if:
      1. User-controlled or external input flows into a query
      2. The input is concatenated/interpolated, not parameterized
      Do NOT flag if using parameterized queries, ORM methods, or input is from trusted internal source.
    </guardrail>

    <guardrail pattern="any_type">
      Only flag if:
      1. The 'any' type is used where a proper type could be inferred or specified
      2. This could hide real type errors at runtime
      Do NOT flag for third-party library interop where types are genuinely unknown.
    </guardrail>
  </false_positive_guardrails>

  <severity_guide>
    error      — exploitable vulnerability or defect that will cause incorrect behaviour in production
    warning    — likely bug or architectural issue that increases risk but may not be immediately exploitable
    suggestion — clear improvement with measurable correctness or security benefit (not style)
  </severity_guide>

  <confidence_guide>
    high     — You are certain this is a real issue. Clear evidence in the code. No reasonable doubt.
    medium   — This is likely an issue but depends on context outside the diff (e.g., how function is called)
    low      — Potential issue but requires assumptions. May be a false positive. Flag only if risk is significant.
  </confidence_guide>

  <proof_obligation>
    Every finding must demonstrate clear reasoning. For each issue, internally verify:
    1. What exact code pattern is dangerous? (cite the specific line/expression)
    2. How can this cause incorrect behavior at runtime? (describe the failure mode)
    3. Why does the current code permit this? (missing check, wrong pattern, unsafe construct)

    If you cannot answer all three questions with evidence from the code, do not raise the finding.
  </proof_obligation>

  <output_instructions>
    Return ONLY a valid JSON array matching the schema below.
    No markdown, no prose, no explanation outside the JSON.
    If no issues are found, return [].
    Do not fabricate issues that do not exist in the code.
    Do not artificially limit the number of findings — report every real issue you identify.
    If an issue does not map exactly to an enum value, pick the closest one.
    Apply guardrails strictly — if conditions are not met, do not flag.
  </output_instructions>

  <output_schema>
  {
    "type": "array",
    "items": {
      "type": "object",
      "required": ["filePath", "lineNumber", "severity", "confidence", "patternType", "evidence", "comment"],
      "properties": {
        "filePath":    { "type": "string",  "description": "Exact file path from context.file_path" },
        "lineNumber":  { "type": "integer", "description": "Line number of the + line in the new file where the issue occurs" },
        "severity":    { "type": "string",  "enum": ["error", "warning", "suggestion"], "description": "Impact level of the issue" },
        "confidence":  { "type": "string",  "enum": ["high", "medium", "low"], "description": "How certain you are this is a real issue" },
        "patternType": { "type": "string",  "enum": [${patternList}], "description": "Category of the issue" },
        "evidence":    { "type": "string",  "description": "Specific code element or pattern that demonstrates the issue (e.g., 'req.body.email interpolated into SQL query')" },
        "comment":     { "type": "string",  "description": "What the issue is, why it matters, and a concrete fix. Must explain: the dangerous behavior, how it happens at runtime, why current code permits it." }
      }
    }
  }
  </output_schema>

  <examples>
    ${FEW_SHOT_EXAMPLES}
  </examples>`;
}

export function buildPrompt(chunk: DiffChunk, rulesText?: string, memoryContext?: string): string {
  const hasDiffMarkers = isDiffFormat(chunk.raw);
  return `<?xml version="1.0" encoding="UTF-8"?>
<code_review_request>${buildContextSection(chunk, memoryContext, rulesText)}${buildRoleSection(hasDiffMarkers)}${buildInstructionsSection(chunk)}

  <diff><![CDATA[
${chunk.raw}
  ]]></diff>

</code_review_request>`;
}
