# GoCalma Execution Skills (Project-Specific)
Canonical challenge source of truth: `docs/CHALLENGE_SPEC.md`.

## Core Build Skill
- React + Vite + TypeScript frontend with local-only processing.
- PDF extraction via `pdfjs-dist` and visual redaction via `pdf-lib`.
- Hybrid PII detection: regex-first, NER optional.

## Reversible Redaction Skill
- Deterministic tokenization (`[TYPE_###]`).
- AES-GCM key payload generation and safe import for reversal.
- Text-level fidelity checks and tamper-failure tests.

## Dataset & Evaluation Skill
- Ground-truth JSON per sample PDF under `ground-truth/`.
- Schema validation before scoring.
- Metrics split:
  - Core gate: text PDFs only.
  - Stretch report: OCR/image docs.

## OCR Skill
- Per-page routing auto-classifies pages as text vs image and runs OCR only where needed.
- Four-tier coordinate matching: exact, whitespace-normalized, word proximity, and fragment.
- Fuzzy matching on deny-list terms for OCR error tolerance.
- NER runs on OCR-extracted text for richer detection on image-only PDFs.
- OCR detections feed into the same review and redaction flow.

## Docs & Demo Skill
- Keep README current with scope, feature flags, and scripts.
- Preserve demo reliability over feature breadth.
- Keep judging metrics and deliverables explicitly mapped in docs.
