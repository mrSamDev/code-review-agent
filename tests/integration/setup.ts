// Set test environment variables BEFORE any imports
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
process.env.BITBUCKET_WEBHOOK_SECRET = "test-secret";
process.env.CURRENT_EMBEDDING_MODEL = "nomic-embed-text:v1.5";
process.env.MEMORY_CONTEXT_TOKEN_CAP = "4000";
process.env.BIAS_THRESHOLDS = JSON.stringify({
  bug: 0.25,
  security: 0.2,
  style: 0.4,
  perf: 0.3,
});

export {};
