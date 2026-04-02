# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

GoCalma is a local-first, browser-based PDF PII redaction tool. Users upload PDFs, the app detects sensitive information (names, addresses, IDs, etc.) entirely in-browser, and exports redacted PDFs with encrypted `.gocalma` key files for reversible restoration. No document content is sent to any server.

## Commands

```bash
npm install && npm run setup   # Install deps + download NER model & OCR language data
npm run dev                    # Start Vite dev server
npm run build                  # TypeScript check + Vite production build
npm run lint                   # ESLint
npm run test                   # Vitest unit tests
npm run test:fast              # Unit tests excluding slow integration/OCR tests
npm run test:watch             # Vitest in watch mode
npm run test:e2e               # Playwright end-to-end tests
npm run test:all               # Unit + e2e combined
npm run evaluate               # Run ground-truth evaluator (reports macro recall)
```

Tests live in `src/tests/` and are configured in `vite.config.ts` (jsdom environment, setup file at `src/tests/setup.ts`). Run a single test file with `npx vitest run src/tests/<file>.test.ts`.

## Architecture

### Detection Pipeline

The core pipeline: **extract text** -> **detect PII** -> **user review** -> **redact** -> **export**.

- **`src/core/pdf/extractor.ts`** — Extracts text and layout from PDFs using `pdfjs-dist`. Produces `ExtractedPdf` with per-page text, bounding boxes, and character spans.
- **`src/core/pii/detector.ts`** — Multi-strategy PII detection combining: regex patterns, local NER (Transformers.js via `@xenova/transformers`), optional local NER server, context-based rules, multi-pass detection with range locking, and allow/deny lists. All detection runs in-browser.
- **`src/core/pii/patterns.ts`** — Regex patterns with per-type confidence scores, optional validators (e.g. Luhn, MOD-97, European ID checksums), and context-gating keywords.
- **`src/core/pii/context-rules.ts`** — Context-based PII detection rules using keyword proximity patterns.
- **`src/core/pii/context-scoring.ts`** — Proximity-based confidence adjustment using keyword distance.
- **`src/core/pii/fuzzy-match.ts`** — Levenshtein distance fuzzy matching for OCR error tolerance on deny-list terms.
- **`src/core/pii/safe-regex.ts`** — Safe regex execution with match limits to prevent ReDoS.
- **`src/core/ocr/ocr-detector.ts`** — Local OCR via `tesseract.js` with per-page routing that auto-classifies pages as text vs image.
- **`src/core/profiles/presets.ts`** — Compliance redaction profiles (Swiss DPA, EU GDPR, Healthcare, Financial, Full Scan).
- **`src/core/detection/face-detector.ts`** — Canvas-based face/photo region detection.
- **`src/core/detection/signature-detector.ts`** — Heuristic signature detection via keyword proximity and ink density.
- **`src/core/detection/webgpu.ts`** — WebGPU acceleration detection with WASM fallback for NER.

### Redaction

- **`src/core/redaction/service.ts`** — Orchestrates the full redaction package: tokenization, visual redaction, OCR overlay redaction, optional page flattening, key file creation, and audit trail generation.
- **`src/core/redaction/pdf-redactor.ts`** — Draws visual redactions on PDF pages using `pdf-lib`.
- **`src/core/ocr/ocr-redaction.ts`** — Pixel-level redaction: renders pages to images, paints black over detected regions, replaces page content. This removes the underlying text layer so redacted content is not selectable/searchable.
- **`src/core/redaction/token-service.ts`** — Replaces PII text with tokens (supports modes: redact, mask, hash, highlight, synthesize).
- **`src/core/redaction/page-flattener.ts`** — Optional full-page flattening for maximum security.
- **`src/core/redaction/synthesizer.ts`** — Generates synthetic replacement data for the "synthesize" redaction mode.
- **`src/core/redaction/risk-score.ts`** — Computes risk severity scores based on detection types and counts.
- **`src/core/redaction/audit-trail.ts`** — Generates audit trail metadata for redacted documents.
- **`src/core/redaction/metadata-scrub.ts`** — Removes PDF metadata fields.

### Security & Restoration

- **`src/core/security/key-manager.ts`** — AES-GCM encryption/decryption for key files. Creates `.gocalma` files containing encrypted token mappings and optionally the original PDF.
- **`src/core/redaction/unredact.ts`** — Restores original documents from a redacted PDF + `.gocalma` key file.

### Types

- **`src/types/domain.ts`** — Central type definitions: `Detection`, `PiiType`, `RedactionMode`, `KeyFilePayload`, `ExtractedPdf`, etc. All PII types are defined in the `PII_TYPES` const array.

### Frontend

React 19 app built with Vite. UI code lives in `src/ui/`.

### Evaluation

- **`scripts/evaluate-ground-truth.ts`** — Evaluates detection recall against ground-truth annotations in `ground-truth/`.
- **`src/core/ground-truth/schema.ts`** + **`src/core/metrics/scoring.ts`** — Schema validation and scoring logic.

## Key Design Decisions

- **Pixel-level redaction**: Text-based pages are rendered to images with redaction regions painted over, then the page is replaced. This removes the text layer entirely, preventing OS data detectors from reading "redacted" content.
- **Detection sources**: Each `Detection` has a `source` field (`regex | ner | ocr | context`) tracking how it was found. OCR detections are handled separately from text detections in the redaction pipeline.
- **Redaction modes**: Five modes (`redact`, `mask`, `hash`, `highlight`, `synthesize`) controlled via `RedactionOptions.mode`.
- **Key file versions**: `KeyFilePayload.version` tracks format evolution (`1.0.0` through `1.2.0`). Version `1.2.0` adds optional password protection and embedded original PDF.

## Bug Investigation Playbook

When debugging detection or redaction bugs in GoCalma, do not patch blindly. Isolate the failing stage first.

- Split the pipeline into stages and verify each one separately: extraction -> detection -> dedupe/filter -> review state -> export/redaction.
- Add temporary logs at the stage boundary that can prove whether the bug is in recognition, filtering, coordinate conversion, or painting.
- For OCR bugs, inspect both the detected text and the final painted rectangle. Correct text with wrong placement usually means a geometry or coordinate-system bug, not a detection bug.
- Treat coordinate systems as a first-class debugging target. Text extraction and OCR must use the same PDF coordinate convention before they enter shared redaction code.
- Do not assume the browser is running the latest fix. After source changes, rebuild or restart the dev server and hard-refresh before concluding the patch failed.
- Prefer reproducing regressions with focused synthetic tests in `src/tests/` before widening heuristics.
- When one fix changes geometry behavior, verify both split-field OCR cases and inline OCR line cases. They may need different bbox strategies.
- Keep debug logs narrow and decision-oriented: log why a candidate was accepted or rejected, not just that the function ran.

## gstack

**Setup (one-time per machine):**
```bash
git submodule update --init --depth 1 .claude/skills/gstack && cd .claude/skills/gstack && ./setup
```

Use the `/browse` skill from gstack for all web browsing. Never use `mcp__claude-in-chrome__*` tools directly.

Available gstack skills: `/office-hours`, `/plan-ceo-review`, `/plan-eng-review`, `/plan-design-review`, `/design-consultation`, `/design-shotgun`, `/design-html`, `/review`, `/ship`, `/land-and-deploy`, `/canary`, `/benchmark`, `/browse`, `/connect-chrome`, `/qa`, `/qa-only`, `/design-review`, `/setup-browser-cookies`, `/setup-deploy`, `/retro`, `/investigate`, `/document-release`, `/codex`, `/cso`, `/autoplan`, `/careful`, `/freeze`, `/guard`, `/unfreeze`, `/gstack-upgrade`, `/learn`.

## Skill routing

When the user's request matches an available skill, ALWAYS invoke it using the Skill
tool as your FIRST action. Do NOT answer directly, do NOT use other tools first.
The skill has specialized workflows that produce better results than ad-hoc answers.

Key routing rules:
- Product ideas, "is this worth building", brainstorming → invoke office-hours
- Bugs, errors, "why is this broken", 500 errors → invoke investigate
- Ship, deploy, push, create PR → invoke ship
- QA, test the site, find bugs → invoke qa
- Code review, check my diff → invoke review
- Update docs after shipping → invoke document-release
- Weekly retro → invoke retro
- Design system, brand → invoke design-consultation
- Visual audit, design polish → invoke design-review
- Architecture review → invoke plan-eng-review
- Save progress, checkpoint, resume → invoke checkpoint
- Code quality, health check → invoke health
