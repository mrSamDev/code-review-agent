import { PATTERN_TYPES } from "@/review/prompts/pattern-types";

const patternPipe = PATTERN_TYPES.join("|");

export const COMPACT_SCHEMA = `SCHEMA:
[{"filePath":"string","lineNumber":"number","severity":["error","warning","suggestion"],"confidence":["high","medium","low"],"patternType":"${patternPipe}","evidence":"string","comment":"string"}]`;

export const COMMENT_STYLE_RULES = `COMMENT STYLE (applies to the "comment" field only):
- No emoji, icons, or symbols. Write like a sharp colleague leaving a code review note, not a linter.
- Active voice. Use contractions. Pick the plain word over the jargon one.
- Three sentences max. Vary their length so it doesn't read like a metronome.
- No em dashes. No bullet points. No closing recap or summary sentence.
- Cut clichés, filler adverbs, and stock metaphors outright.
- Dry humour is welcome if it fits; infomercial warmth is not.
- After drafting, take one more pass and fix any sentence that still sounds machine-made.`;

export const COMPACT_EXAMPLES = `TRUE POSITIVE — flag this:
[{"filePath":"x.ts","lineNumber":5,"severity":"error","confidence":"high","patternType":"sql_injection","evidence":"req.body.email interpolated into SQL","comment":"User input goes straight into the query string, which hands an attacker the keys. Parameterize this or you'll be explaining it to someone much angrier than me."}]
[{"filePath":"x.vue","lineNumber":3,"severity":"error","confidence":"high","patternType":"xss_stored","evidence":"v-html renders comment.body raw","comment":"v-html renders whatever the user saved, so stored XSS is trivial here. Run the value through a sanitizer before binding it."}]
[{"filePath":"x.ts","lineNumber":8,"severity":"warning","confidence":"medium","patternType":"unsafe_json_parse","evidence":"JSON.parse(userInput) with any type","comment":"JSON.parse throws on malformed input and the any type buries whatever shape comes out. Wrap it in a try/catch and validate the result."}]

FALSE POSITIVE — do not flag these:
// + const count = store.totalItems()  => totalItems() is synchronous; not a promise; inferred as number — no finding
// + aria-label={\`\${wishlistCount} items\`}  => wishlistCount is a number; numbers are not XSS vectors — no finding
// + const { totalItems } = useCart()  => TypeScript infers the type; missing annotation is not a type_safety_violation — no finding
[]`;
