# Changelog

All notable changes to KavalX will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Initial open source release
- Bitbucket webhook support for pull request reviews
- AI-powered code review via LLM integration
- BullMQ job queue for async review processing
- Memory systems (episodic, semantic, procedural)
- Review rules engine with CRUD management
- Prompt assembly with XML-structured templates
- A/B routing for review prompt experiments
- Comment formatting and posting to Bitbucket
- Dashboard for webhook event monitoring and stats
- CLI tools for rules management, atoms, and token analysis
- Prometheus metrics endpoint
- Structured JSON logging with Pino
- Docker and docker-compose support
- pgvector-powered semantic search for review memory
- Memory consolidation pipeline
- Bias audit for author profiles
- Semaphore-based concurrency control
- Diff fetching and parsing for multiple platforms

### Infrastructure
- Fastify v5 web framework
- Drizzle ORM with PostgreSQL and pgvector
- BullMQ with Redis for job queuing
- PM2 ecosystem configuration
- TypeScript with strict mode
- Node.js >= 25.0.0 requirement
- Vitest for testing (unit + integration)
- Testcontainers for integration test isolation

## [0.1.0] - 2025-01-01

### Added
- Project inception
- Core webhook handler
- Basic review pipeline
- Bitbucket API client