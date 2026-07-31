# Security Policy

## Supported Versions

KavalX is currently in active development. Security updates are applied to the
latest release on the `main` branch.

| Version | Supported          |
| ------- | ------------------ |
| main    | :white_check_mark: |
| < 1.0   | :x:                |

## Reporting a Vulnerability

**Do not report security vulnerabilities through public GitHub issues.**

Instead, please report them using one of the following methods:

### Preferred: Private Vulnerability Disclosure

1. Go to the repository's **Security** tab
2. Click **"Report a vulnerability"**
3. Fill in the advisory form with:
   - Description of the vulnerability
   - Steps to reproduce
   - Potential impact
   - Suggested fix (if you have one)

### Alternative: Email

Send a detailed report to the maintainers. Include:

- **Type of vulnerability** (e.g., injection, XSS, auth bypass)
- **Full paths of source files** related to the vulnerability
- **Steps to reproduce** — configuration, input, or conditions required
- **Impact** — what an attacker could accomplish
- **Possible mitigations** — if you have ideas

## What to Expect

- **Acknowledgment** within 48 hours
- **Initial assessment** within 5 business days
- **Regular updates** on progress toward a fix
- **Credit** in the security advisory (unless you prefer to remain anonymous)

## Response Timeline

| Stage | Timeframe |
|-------|-----------|
| Acknowledgment | 48 hours |
| Triage & assessment | 5 business days |
| Fix development | Varies by severity |
| Advisory published | After fix is released |

## Severity Levels

We use [CVSS 3.1](https://www.first.org/cvss/calculator/3.1) for scoring:

| Severity | CVSS Range | Response Priority |
|----------|------------|-------------------|
| Critical | 9.0 – 10.0 | Immediate |
| High | 7.0 – 8.9 | Within 24 hours |
| Medium | 4.0 – 6.9 | Within 1 week |
| Low | 0.1 – 3.9 | Next release |

## Security Best Practices for Contributors

- **Never commit secrets** — API keys, passwords, tokens, or connection strings
- **Use `.env.example`** for environment variable templates, never real values
- **Validate all inputs** — use Zod schemas for external data
- **Sanitize outputs** — especially when posting comments to git platforms
- **Keep dependencies updated** — run `pnpm audit` regularly
- **Use HTTPS** — for all external API calls
- **Principle of least privilege** — database connections, Redis access, webhook permissions

## Known Security Considerations

- **Webhook signatures** — KavalX validates incoming webhook signatures. Disable this only in development.
- **LLM API keys** — Stored as environment variables. Never expose in logs or responses.
- **Database credentials** — Configured via `DATABASE_URL`. Rotate regularly.
- **Redis** — Used for job queuing. Ensure it's not exposed to the public internet.

## Responsible Disclosure

We believe in responsible disclosure. If you follow the process above, we will:

1. Work with you to understand and resolve the issue
2. Credit you in the security advisory (if desired)
3. Not take legal action against researchers acting in good faith
4. Notify affected users promptly after a fix is available

Thank you for helping keep KavalX and its users safe.