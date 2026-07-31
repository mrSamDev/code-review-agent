// Concrete one-shot examples anchor severity calibration and output format.
// Using realistic but synthetic snippets avoids leaking real code patterns.

export const FEW_SHOT_EXAMPLES = `
<example>
  <diff_snippet>
+  const user = await db.query(\`SELECT * FROM users WHERE email = '\${req.body.email}'\`)
  </diff_snippet>
  <expected_output>
    [
      {
        "filePath": "src/auth/login.ts",
        "lineNumber": 42,
        "severity": "error",
        "confidence": "high",
        "patternType": "sql_injection",
        "evidence": "req.body.email interpolated into SQL query string",
        "comment": "User-supplied req.body.email is interpolated directly into the SQL string. An attacker can inject arbitrary SQL (e.g. ' OR '1'='1). Use parameterised queries: db.query('SELECT * FROM users WHERE email = $1', [req.body.email])"
      }
    ]
  </expected_output>
</example>

<example>
  <diff_snippet>
+  <div v-html="comment.body" />
  </diff_snippet>
  <expected_output>
    [
      {
        "filePath": "src/components/CommentCard.vue",
        "lineNumber": 17,
        "severity": "error",
        "confidence": "high",
        "patternType": "xss_stored",
        "evidence": "v-html renders comment.body without sanitization",
        "comment": "v-html renders raw HTML from comment.body without sanitization. If comment.body contains user-submitted content, this is a stored XSS vector. Either render as plain text ({{ comment.body }}) or sanitize with DOMPurify before binding."
      }
    ]
  </expected_output>
</example>

<example>
  <diff_snippet>
+  const data: any = JSON.parse(userInput)
  </diff_snippet>
  <expected_output>
    [
      {
        "filePath": "src/utils/parser.ts",
        "lineNumber": 8,
        "severity": "warning",
        "confidence": "high",
        "patternType": "unsafe_json_parse",
        "evidence": "JSON.parse on userInput with any type annotation",
        "comment": "JSON.parse on unvalidated userInput can throw at runtime if input is malformed. The any type hides potential type errors. Wrap in try/catch and use a proper type: try { const data: MyType = JSON.parse(userInput) } catch (e) { handleError(e) }"
      }
    ]
  </expected_output>
</example>
`;
