# Security Policy

## Reporting a Vulnerability

We take the security of ShipGuard-Agent seriously. If you discover a security vulnerability, please do **not** open a public issue.

Instead, send a detailed report to **security@shipguard.dev**.

We will acknowledge receipt within **48 hours** and send a more detailed response within **5 business days** indicating the next steps.

### What to Include in Your Report

- Type of vulnerability (e.g., SQL injection, XSS, authentication bypass)
- Full steps to reproduce the issue
- Affected versions and components
- Proof of concept or exploit code (if available)
- Potential impact and your assessment of severity

### What to Expect

1. **Acknowledgment**: We will confirm receipt within 48 hours
2. **Triage**: We will assess the report within 5 business days
3. **Fix**: We will develop and test a fix, typically within 14 days for critical issues
4. **Release**: A patched version will be published, and you will be credited (if desired)

We ask that you allow us time to fix and release a patch before disclosing the vulnerability publicly.

## Supported Versions

| Version | Supported |
|---------|-----------|
| 0.1.x   | Yes       |

Only the latest minor release receives security patches. If you are on an older version, please upgrade first.

## Security Measures

- All API routes are protected by internal token authentication
- GitHub webhooks use HMAC-SHA256 signature verification
- Session secrets and encryption keys are validated at startup via Zod schemas
- Database connections use connection pooling with strict limits
- All secrets are injected via environment variables, never hardcoded
- Graceful shutdown hooks ensure proper connection cleanup
