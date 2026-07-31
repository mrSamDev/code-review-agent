export const LANGUAGE_BLOCKS: Record<string, string> = {
  ts: `TS: flag explicit type assertions (as X, !.), unawaited calls to functions that are verifiably async, explicit any that erases meaningful type info, unsafe unknown, == where === needed`,
  js: `JS: flag eval(), prototype pollution, async in forEach, unhandled .then(), accidental globals, == where === needed`,
  php: `PHP: flag raw SQL interpolation, unescaped output, direct $_GET/$_POST, missing eager loading, missing try/catch`,
  vue: `VUE: flag v-html on user content, v-for without :key, prop mutation, secrets in templates, missing prop validation`,
  default: `GENERAL: flag injection vectors, auth gaps, hardcoded secrets, error leaks, missing cleanup`,
};

export const FALSE_POSITIVE_RULES = `FP GUARDRAILS:
- race_condition => concurrent mutation of shared mutable state required; read-only access is not a race
- memory_leak => allocated resource with no reachable teardown path; short-lived or stack-scoped allocations are not leaks
- unhandled_promise => only flag if the callee is verifiably async or its return type is a promise/future; synchronous functions are not async
- type_safety_violation => requires an explicit unsafe type annotation or cast; compiler-inferred types are typed — missing annotation alone is not a violation
- xss_* => requires user-controlled input of a string type flowing into an HTML/DOM sink; non-string types (numbers, booleans) cannot carry script payloads
- sql_injection => untrusted input must reach a query sink via string concatenation or interpolation; parameterized values are safe
- any_type => hides meaningful runtime risk; only flag where type erasure creates an observable safety gap`;

export const CORRECTNESS_RULES = `CORRECTNESS: flag null/undefined dereference on method calls (e.g. x.y() where x may be null), divide-by-zero on array.length or count denominators, array.splice/slice with -1 index when findIndex may return -1, direct mutation of a parameter array when the function signature implies a return value, off-by-one in >= vs > comparisons against time or count thresholds`;

export const BACKEND_RULES = `BACKEND: parameterize SQL, validate auth on mutations, sanitize inputs, handle errors in IO`;
export const FRONTEND_RULES = `FRONTEND: sanitize user HTML, stable list keys, no direct prop mutation, XSS vectors`;
export const ASYNC_RULES = `ASYNC: flag only where a returned promise or future has no await/catch and an unhandled rejection is observable at runtime; flag timers or listeners allocated with no teardown path`;
export const FS_RULES = `FS: normalize paths, never pass user input raw to fs, close handles`;
export const PARSE_RULES = `PARSE: validate before JSON.parse, avoid eval/new Function`;
