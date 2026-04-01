---
description: Core identity and constraints of the GoCalma project
globs: ["**/*"]
---

# Project Identity

GoCalma is a local-first, browser-based PDF PII redaction tool. Everything runs in-browser — no document content is ever sent to any server.

## Non-Negotiable Constraints

- **Zero data transmission**: All PDF parsing, detection, OCR, redaction, and restoration happen locally in the browser. Never introduce code that sends document content externally.
- **Local-only AI**: No remote model calls. NER runs via Transformers.js in-browser. OCR runs via tesseract.js locally.
- **User review before redaction**: The user must always review detected PII before any redaction is applied. Never auto-redact without user confirmation.
- **Reversible redaction**: Encrypted `.gocalma` key files allow un-redaction. Never break this contract.
- **Open-source compatible**: All dependencies must be open-source compatible.

## Target Languages

EN, DE, FR, IT, ES (LTR European languages).

## PII Types in Scope

Names, addresses, phones, emails, AHV/AVS, SSN-like IDs, passport IDs, patient IDs, insurance numbers, IBAN, card/account numbers.
