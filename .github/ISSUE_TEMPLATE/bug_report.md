---
name: Bug Report
about: Report a bug or unexpected behavior in KavalX
title: 'bug: '
labels: bug, triage
assignees: ''
---

## Bug Description

A clear and concise description of what the bug is.

## Steps to Reproduce

1. Set up the following configuration: `...`
2. Send a webhook payload with `...`
3. Wait for the review worker to process `...`
4. Observe `...`

## Expected Behavior

What you expected to happen.

## Actual Behavior

What actually happened.

## Environment

- **KavalX version**: [e.g., 1.0.0, commit hash]
- **Node.js version**: [e.g., 25.0.0]
- **PostgreSQL version**: [e.g., 15.4]
- **Redis version**: [e.g., 7.2]
- **Git platform**: [e.g., Bitbucket Cloud, Bitbucket Server, GitHub]
- **LLM provider**: [e.g., OpenAI, xAI, Anthropic]
- **OS**: [e.g., Ubuntu 22.04, macOS 14]

## Logs

<details>
<summary>Relevant log output</summary>

```log
Paste relevant logs here. Remove any sensitive information (API keys, tokens, etc.).
```

</details>

## Configuration

<details>
<summary>Environment (redacted)</summary>

```env
# Paste relevant .env values here. REDACT ALL SECRETS.
DATABASE_URL=postgresql://...
REDIS_URL=redis://...
# DO NOT paste actual API keys or passwords
```

</details>

## Additional Context

Add any other context about the problem. Screenshots, links to related issues, etc.

## Possible Solution

If you have an idea of what went wrong or how to fix it, describe it here.