export const LANGUAGE_RULES: Record<string, string> = {
  ts: `
**TypeScript-specific checks**
- Type assertions (as X, <X>) that bypass the compiler
- Non-null assertions (!.) on values that could be null/undefined
- Promises returned from async functions that are never awaited
- Generic constraints that are too broad or missing
- Misuse of unknown vs any — any silently disables type checking
- Module augmentation or declaration merging that widens a type unsafely`,

  js: `
**JavaScript-specific checks**
- Use of eval(), new Function(), or setTimeout/setInterval with a string argument
- Prototype pollution via Object.assign or recursive merge
- Async/await inside Array.forEach (errors silently swallowed)
- Unhandled promise rejections — .then() without .catch()
- Accidental global variable creation (missing var/let/const)
- Equality with == instead of === where type coercion could hide a bug`,

  php: `
**PHP-specific checks**
- Raw SQL with string interpolation or concatenation
- Unescaped output in Blade/HTML context
- Direct superglobal access ($_GET, $_POST, $_SERVER) without validation
- Missing Eloquent eager loading causing N+1
- Business logic placed directly in controllers
- Missing try/catch around external HTTP calls, DB transactions, or file operations`,

  vue: `
**Vue-specific checks**
- v-html binding on user-supplied content (stored XSS)
- v-for without :key, or :key="index" on lists that can reorder
- Direct mutation of a prop instead of emitting an event
- Secrets or tokens referenced in component code
- Missing prop validation (no type, required, or validator defined)
- Reactive state mutated outside of the component that owns it`,

  default: `
**General checks**
- Injection vectors: any user-controlled value flowing into a query, shell command, or HTML render
- Missing authentication or authorization checks on sensitive operations
- Hardcoded credentials, tokens, or keys
- Error messages that leak internal stack traces or system paths
- Resources opened without guaranteed cleanup`,
};
