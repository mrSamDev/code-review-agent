# Contributing to KavalX

Thanks for your interest in contributing! KavalX is an AI code review guardian that watches pull requests and calls out problems before they land in main.

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Setup](#development-setup)
- [How to Contribute](#how-to-contribute)
- [Pull Request Process](#pull-request-process)
- [Coding Standards](#coding-standards)
- [Commit Messages](#commit-messages)
- [Reporting Bugs](#reporting-bugs)
- [Requesting Features](#requesting-features)
- [License](#license)

## Code of Conduct

This project adheres to the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code.

## Getting Started

1. **Fork** the repository on GitHub/Bitbucket
2. **Clone** your fork locally:
   ```bash
   git clone https://github.com/YOUR_USERNAME/kavalx.git
   cd kavalx
   ```
3. **Install** dependencies:
   ```bash
   pnpm install
   ```
4. **Set up** your environment:
   ```bash
   cp .env.example .env
   # Edit .env with your local configuration
   ```
5. **Start** the development server:
   ```bash
   pnpm dev
   ```

## Development Setup

### Prerequisites

- **Node.js** >= 25.0.0
- **pnpm** (package manager)
- **PostgreSQL** 15+ with pgvector extension
- **Redis** 7+

### Using Docker

The `docker-compose.yml` file provides PostgreSQL (with pgvector) and Redis:

```bash
docker-compose up -d
```

### Database Setup

```bash
pnpm db:generate   # Generate migration files
pnpm db:migrate    # Run migrations
```

### Running Tests

```bash
pnpm test          # Run once
pnpm test:watch    # Watch mode
pnpm test:ui       # Browser UI
```

### Building

```bash
pnpm build         # Compile TypeScript
pnpm start         # Run production build
```

## How to Contribute

### Good First Issues

Look for issues tagged `good first issue` or `help wanted`. These are great entry points.

### Types of Contributions

- **Bug fixes** — Fix something that's broken
- **Features** — Add new capabilities (open an issue first)
- **Documentation** — Improve README, add examples, clarify behavior
- **Tests** — Increase coverage, add edge cases
- **Performance** — Make things faster or use less memory
- **Refactoring** — Clean up code without changing behavior

## Pull Request Process

1. **Create a branch** from `main`:
   ```bash
   git checkout -b feature/your-feature-name
   # or
   git checkout -b fix/your-fix-name
   ```

2. **Make your changes** and commit them with clear messages.

3. **Add or update tests** for your changes. We expect:
   - Unit tests for new functions/modules
   - Integration tests for end-to-end behavior
   - All existing tests must pass

4. **Run the full test suite**:
   ```bash
   pnpm test
   ```

5. **Push your branch** and open a Pull Request against `main`.

6. **Fill out the PR template** completely. Describe:
   - What changes you made
   - Why you made them
   - How to test them
   - Any breaking changes

7. **Address review feedback** promptly. KavalX itself may review your PR!

8. **Get approval** — at least one maintainer must approve before merging.

### PR Requirements

- [ ] All tests pass
- [ ] Code follows project style (no linting errors)
- [ ] New code has tests
- [ ] Documentation updated if needed
- [ ] No unnecessary dependencies added
- [ ] Commit history is clean and readable

## Coding Standards

### TypeScript

- **Strict mode** is enabled — respect it
- Prefer **`interface`** over `type` where possible
- Use **Zod** for runtime validation of external data
- Avoid `any` — use `unknown` and narrow
- Prefer `async/await` over raw promises

### Architecture

- **src/review/** — Review pipeline, LLM client, prompt assembly
- **src/memory/** — Episodic, semantic, and procedural memory systems
- **src/webhooks/** — Route handling, event storage, dashboard
- **src/queue/** — BullMQ workers and job management
- **src/db/** — Database client and migrations
- **src/observability/** — Logging and metrics

### Style

- 2-space indentation
- Single quotes for strings
- Trailing commas in multiline
- Named exports preferred over default exports
- Keep files focused — one module per file

## Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <subject>

<body>

<footer>
```

### Types

| Type | Description |
|------|-------------|
| `feat` | New feature |
| `fix` | Bug fix |
| `docs` | Documentation only |
| `test` | Adding or updating tests |
| `refactor` | Code restructuring without behavior change |
| `perf` | Performance improvement |
| `chore` | Build, tooling, or infrastructure |
| `ci` | CI/CD changes |

### Examples

```
feat(review): add GitHub webhook support
fix(memory): resolve embedding dimension mismatch
docs(readme): add architecture diagram
test(queue): add integration tests for consolidation worker
refactor(prompt): extract language rules into separate module
```

## Reporting Bugs

Open a [Bug Report issue](../../issues/new?template=bug_report.md) with:

1. **Reproduction steps** — How to trigger the bug
2. **Expected behavior** — What should happen
3. **Actual behavior** — What happened instead
4. **Environment** — Node version, OS, database version
5. **Logs** — Relevant log output (redact secrets)

## Requesting Features

Open a [Feature Request issue](../../issues/new?template=feature_request.md) with:

1. **Problem statement** — What problem does this solve?
2. **Proposed solution** — How should it work?
3. **Alternatives considered** — What else did you think about?
4. **Additional context** — Screenshots, examples, links

## License

By contributing to KavalX, you agree that your contributions will be licensed under the [ISC License](LICENSE).

---

Questions? Open an issue or start a discussion. We're friendly.