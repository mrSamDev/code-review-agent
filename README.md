# KavalX

Automated code reviews for pull requests on Bitbucket and GitHub.

## What it does

When someone opens or updates a PR, a webhook fires. Fastify catches it, BullMQ queues the job, and a worker feeds the diff to an LLM. We chunk large diffs to fit the model's context window, and we pull related code from vector memory so the review isn't flying blind. Findings go back as PR comments. Everything persists in PostgreSQL with pgvector for semantic recall.

## How it fits together

```
Git platform ──webhook──▶ Fastify ──enqueue──▶ BullMQ/Redis ──worker──▶ LLM
                              │                                        │
                              └────── PostgreSQL (reviews, memory) ◄────┘
```

## What you need

Node.js 22 or newer. We run TypeScript through tsx, so there's no build step in dev. PostgreSQL 15 with pgvector. Redis 7. That's the lot.

## Get it running

```bash
pnpm install
docker-compose up -d
cp .env.example .env
# Add your tokens: BITBUCKET_WEBHOOK_SECRET, BITBUCKET_ACCESS_TOKEN, etc.
pnpm db:migrate
pnpm dev
```

## Environment variables

Key vars. Check `.env.example` for the rest.

| Var | What it's for |
|-----|---------------|
| `DATABASE_URL` | Postgres connection string |
| `REDIS_URL` | Redis connection string |
| `PROVIDER` | LLM backend: `ollama`, `anthropic`, `openai`, `azure`, `groq` |
| `LLM_MODEL` | Model name for the active provider |
| `OLLAMA_URL` | Local Ollama endpoint |
| `ANTHROPIC_API_KEY` | Required when PROVIDER=anthropic |
| `OPENAI_API_KEY` | Required when PROVIDER=openai |
| `BITBUCKET_WEBHOOK_SECRET` | Bitbucket webhook HMAC secret |
| `BITBUCKET_ACCESS_TOKEN` | Bitbucket API token |
| `GITHUB_WEBHOOK_SECRET` | GitHub webhook secret (optional) |
| `GITHUB_ACCESS_TOKEN` | GitHub API token (optional) |
| `WORKER_CONCURRENCY` | Review worker threads |
| `FEEDBACK_WORKER_CONCURRENCY` | Feedback worker threads |
| `CHUNK_CONCURRENCY` | Parallel chunks per review |

## Scripts

```bash
pnpm dev              # dev server with watch
pnpm start            # production
pnpm build            # compile types for dist/

pnpm db:generate      # drizzle-kit generate
pnpm db:migrate       # run migrations
pnpm db:push          # push schema changes
pnpm flush:dedup      # flush webhook dedup store

pnpm test             # run tests
pnpm test:watch       # watch mode
pnpm test:coverage    # with coverage

pnpm lint             # biome lint
pnpm lint:fix         # biome check --write
pnpm lint:attempt     # forbid attempt() in critical paths
```

## Routes

| Route | What it does |
|-------|--------------|
| `POST /webhook/bitbucket` | Bitbucket webhook ingress |
| `POST /webhook/github` | GitHub webhook ingress |
| `GET /health` | Liveness probe |
| `GET /ready` | Readiness probe (`?depth=deep` for full checks) |
| `GET /metrics` | Prometheus metrics |

## Where the code lives

```
src/
  analysis/       # Static analysis
  analytics/      # Metrics and telemetry
  api/            # Bitbucket and GitHub API clients
  ast/            # AST utilities
  auth/           # Authentication
  cli/            # CLI tools
  contexts/       # DI contexts (db, queue, LLM, observability)
  db/             # Drizzle schema and migrations
  di/             # Dependency injection wiring
  lib/llm/        # LLM providers and failover
  memory/         # Embeddings and semantic retrieval
  observability/  # Pino logs and Prometheus metrics
  platform/       # Webhook adapters
  query/          # Database queries
  queue/          # BullMQ setup and workers
  review/         # Review pipeline
  routes/         # HTTP route handlers
  startup/        # Boot sequence (health checks, cron)
  types/          # Shared types and Zod schemas
  utils/          # Utilities
  webhooks/       # Validation, event store, enqueue
  app.ts          # Fastify setup
  config.ts       # Environment configuration
  index.ts        # Entry point
  shutdown.ts     # Graceful shutdown
  workers.ts      # Worker pool
```

GPL-3.0
