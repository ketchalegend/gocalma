---
description: Architecture rules and module boundaries
globs: ["src/**/*"]
---

# Architecture

## Detection Pipeline

`extract text` -> `detect PII` -> `user review` -> `redact` -> `export`

## Module Boundaries

- `src/core/pdf/` — PDF extraction and guards. Uses `pdfjs-dist`.
- `src/core/pii/` — PII detection: regex patterns (`patterns.ts`), multi-strategy detector (`detector.ts`). Detection sources: `regex | ner | ocr | context`.
- `src/core/ocr/` — OCR detection (`ocr-detector.ts`) and pixel-level redaction (`ocr-redaction.ts`). Gated by feature flag.
- `src/core/redaction/` — Redaction orchestration (`service.ts`), visual redaction (`pdf-redactor.ts`), tokenization, page flattening, synthesis, risk scoring, audit trails, metadata scrubbing, un-redaction.
- `src/core/security/` — AES-GCM encryption/decryption for `.gocalma` key files.
- `src/types/domain.ts` — Central type definitions. All PII types defined in `PII_TYPES` const array.
- `src/ui/` — React 19 frontend built with Vite.

## Key Design Patterns

- **Pixel-level redaction**: Pages are rendered to images, redaction regions painted over, then the page is replaced. This removes the text layer entirely.
- **Detection sources**: Every `Detection` has a `source` field tracking how it was found. OCR detections are handled separately in the redaction pipeline.
- **Five redaction modes**: `redact`, `mask`, `hash`, `highlight`, `synthesize` — controlled via `RedactionOptions.mode`.
- **Key file versioning**: `KeyFilePayload.version` tracks format evolution (1.0.0 through 1.2.0).
