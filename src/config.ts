import { z } from "zod";

const configSchema = z.object({
  VERBOSE_ERRORS: z.coerce.boolean().default(false),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default("0.0.0.0"),

  // Observability
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
  WORKER_ID: z.string().default(""),

  // Database
  DATABASE_URL: z
    .string()
    .url()
    .startsWith("postgresql://")
    .default("postgresql://localhost:5432/test"),

  // Redis
  REDIS_URL: z.string().url().startsWith("redis://").default("redis://localhost:6379"),

  // Ollama
  OLLAMA_URL: z.string().url().default("http://localhost:11434"),
  OLLAMA_MODEL: z.string().default("qwen2.5:latest"),
  OLLAMA_API_KEY: z.string().optional(),

  // GitHub
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_ACCESS_TOKEN: z.string().optional(),

  // Bitbucket
  BITBUCKET_WEBHOOK_SECRET: z.string().min(1, "BITBUCKET_WEBHOOK_SECRET must be set"),
  BITBUCKET_API_BASE: z.string().url().default("https://api.bitbucket.org/2.0"),
  BITBUCKET_ACCESS_TOKEN: z
    .string({
      message: "BITBUCKET_ACCESS_TOKEN must be set",
    })
    .refine(
      (val) => val !== "dev-token",
      "BITBUCKET_ACCESS_TOKEN cannot be 'dev-token' - set a real token in production"
    ),

  // Memory
  MEMORY_CONTEXT_TOKEN_CAP: z.coerce.number().default(4000),
  CURRENT_EMBEDDING_MODEL: z.string().default("nomic-embed-text:v1.5"),

  // LLM
  PROVIDER: z.enum(["ollama", "anthropic", "openai", "azure", "groq"]).default("ollama"),
  FALLBACK_PROVIDER: z.enum(["ollama", "anthropic", "openai", "azure", "groq"]).optional(),
  LLM_MODEL: z.string().default("qwen2.5:latest"),
  LLM_PROVIDER: z.string().default("ollama"),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-4-20250514"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  AZURE_OPENAI_ENDPOINT: z.string().optional(),
  AZURE_OPENAI_API_KEY: z.string().optional(),
  AZURE_OPENAI_DEPLOYMENT: z.string().default("gpt-4"),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default("llama-3.3-70b-versatile"),

  // Worker concurrency
  WORKER_CONCURRENCY: z.coerce.number().default(5),
  FEEDBACK_WORKER_CONCURRENCY: z.coerce.number().default(2),

  // Chunk review concurrency
  CHUNK_CONCURRENCY: z.coerce.number().default(3),

  // LLM timeout (ms) per provider — used in agent loop
  LLM_TIMEOUT_MS: z.coerce.number().default(120000),

  // LLM concurrency limits
  LLM_PROVIDER_CONCURRENCY: z
    .string()
    .transform((s) => {
      try {
        return JSON.parse(s) as Record<string, number>;
      } catch (_e) {
        throw new Error(`LLM_PROVIDER_CONCURRENCY must be valid JSON: ${s}`);
      }
    })
    .default(() => ({ ollama: 5, anthropic: 3, openai: 5, azure: 5, groq: 5 })),

  // Database pool sizing
  DB_POOL_HTTP: z.coerce.number().default(10),
  DB_POOL_WORKER: z.coerce.number().default(20),

  // Queue admission and retry
  QUEUE_MAX_DEPTH: z.coerce.number().default(500),
  QUEUE_ATTEMPTS: z.coerce.number().default(3),
  QUEUE_BACKOFF_TYPE: z.enum(["fixed", "exponential"]).default("exponential"),
  QUEUE_BACKOFF_DELAY: z.coerce.number().default(5000),

  // Max diff and file guards
  MAX_DIFF_SIZE_BYTES: z.coerce.number().default(5 * 1024 * 1024), // 5MB
  MAX_FILES_PER_REVIEW: z.coerce.number().default(50),

  // Max chunk size
  MAX_CHUNK_SIZE: z.coerce.number().default(15000),

  // Bias thresholds (JSON string)
  BIAS_THRESHOLDS: z
    .string()
    .transform((s) => {
      try {
        return JSON.parse(s);
      } catch (_e) {
        throw new Error(`BIAS_THRESHOLDS must be valid JSON: ${s}`);
      }
    })
    .default(
      JSON.stringify({
        bug: 0.25,
        security: 0.2,
        style: 0.4,
        perf: 0.3,
      })
    ),

  // Analytics export directory (optional)
  ANALYTICS_EXPORT_DIR: z.string().optional(),

  // Feature flags
  DISABLE_FAILOVER_MUTEX: z.coerce.boolean().default(false),
  AGENT_REVIEW: z.coerce.boolean().default(false),
});

export type Config = z.infer<typeof configSchema>;

let CACHED_CONFIG: Config | null = null;

function deepFreeze<T extends Record<string, unknown>>(obj: T): T {
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze(val as Record<string, unknown>);
    }
  }
  return obj;
}

export function loadConfig(env?: Record<string, string | undefined>): Config {
  if (!env && CACHED_CONFIG) {
    return CACHED_CONFIG;
  }

  const result = configSchema.safeParse(env ?? process.env);

  if (!result.success) {
    const errors = result.error.issues.map((e) => `  ${e.path.join(".")}: ${e.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${errors}`);
  }

  const config = deepFreeze(result.data) as Config;
  if (!env) CACHED_CONFIG = config;
  return config;
}

export function getConfig(): Config {
  return loadConfig();
}

/** Force a fresh reload from environment on next access. Used in tests after setting env vars. */
export function reloadConfig(): void {
  CACHED_CONFIG = null;
}

export type ConfigGetter = () => string;
