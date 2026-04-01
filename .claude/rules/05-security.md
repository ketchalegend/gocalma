---
description: Security rules for a privacy-focused redaction tool
globs: ["**/*"]
---

# Security

## Privacy is the Product

This is a privacy tool. Security bugs here are product-breaking, not just technical debt.

## Rules

- Never introduce network calls that transmit document content, extracted text, or detection results.
- Never log PII values to the console in production builds.
- Key files use AES-GCM encryption — never weaken the crypto.
- Pixel-level redaction must fully remove the text layer. A "redacted" page with a selectable text layer underneath is a security vulnerability.
- Metadata scrubbing (`metadata-scrub.ts`) must run during redaction to remove PDF metadata fields.
- Never commit real personal data to the repository. Use synthetic data only.
- `.gocalma` key files contain encrypted sensitive data — never commit real key files.
