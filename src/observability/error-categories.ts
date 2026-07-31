import { ErrorCategory } from "@/observability/runtime-events";

export type { ErrorCategory };

class CategorizedError extends Error {
  readonly code: ErrorCategory;

  constructor(message: string, code: ErrorCategory, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = new.target.name;
  }
}
class LLMTimeoutError extends CategorizedError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ErrorCategory.LLM_TIMEOUT, options);
  }
}
class LLMRateLimitError extends CategorizedError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ErrorCategory.LLM_RATE_LIMIT, options);
  }
}
class LLMSchemaError extends CategorizedError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ErrorCategory.LLM_SCHEMA_ERROR, options);
  }
}
class PlatformRateLimitError extends CategorizedError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ErrorCategory.PLATFORM_RATE_LIMIT, options);
  }
}
class DbConnectionError extends CategorizedError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ErrorCategory.DB_CONNECTION_ERROR, options);
  }
}
class EmbeddingFailureError extends CategorizedError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ErrorCategory.EMBEDDING_FAILURE, options);
  }
}
class OomError extends CategorizedError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, ErrorCategory.OOM, options);
  }
}

const ERROR_MATCHERS: Array<{
  category: ErrorCategory;
  match: (name: string, msg: string) => boolean;
}> = [
  {
    category: ErrorCategory.OOM,
    match: (name, msg) => name === "RangeError" && msg.includes("out of memory"),
  },
  {
    category: ErrorCategory.LLM_TIMEOUT,
    match: (name, msg) =>
      name === "AbortError" ||
      msg.includes("timeout") ||
      msg.includes("abort"),
  },
  {
    category: ErrorCategory.DB_CONNECTION_ERROR,
    match: (_, msg) =>
      msg.includes("econnrefused") ||
      msg.includes("connection refused") ||
      (msg.includes("connection pool") && msg.includes("timeout")),
  },
  {
    category: ErrorCategory.EMBEDDING_FAILURE,
    match: (_, msg) => msg.includes("embedding") || msg.includes("embed"),
  },
  {
    category: ErrorCategory.LLM_SCHEMA_ERROR,
    match: (_, msg) =>
      msg.includes("json") ||
      msg.includes("non-json") ||
      msg.includes("invalid shape"),
  },
  {
    category: ErrorCategory.PLATFORM_RATE_LIMIT,
    match: (_, msg) =>
      (msg.includes("429") || msg.includes("rate limit")) &&
      (msg.includes("bitbucket") || msg.includes("github") || msg.includes("api.")),
  },
  {
    category: ErrorCategory.LLM_RATE_LIMIT,
    match: (_, msg) =>
      msg.includes("429") ||
      msg.includes("rate limit") ||
      msg.includes("rate_limit"),
  },
];

export function categorizeError(error: unknown): ErrorCategory {
  if (error instanceof Error === false) {
    return ErrorCategory.UNKNOWN;
  }

  if (error instanceof CategorizedError) return error.code;

  const msg = error.message.toLowerCase();
  const name = error.name;

  for (const matcher of ERROR_MATCHERS) {
    if (matcher.match(name, msg)) {
      return matcher.category;
    }
  }

  return ErrorCategory.UNKNOWN;
}
