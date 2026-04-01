---
description: Rules for maintaining and improving PII detection quality
globs: ["src/core/pii/**/*", "src/core/ocr/**/*"]
---

# Detection Quality

## Current Baseline

- Core text-PDF macro recall: 100.00% (up from 97.50% after Phase 1)
- Never ship changes that reduce this metric without explicit approval.

## Detection Strategies (Layered)

1. Contextual regex and rule-based matching (`patterns.ts`)
2. Layout-aware heuristics
3. Local NER enrichment with Transformers.js
4. Local OCR for scanned/image-heavy documents (`tesseract.js`)
5. Post-processing and deduplication

## Rules for Detection Changes

- Always run `npm run evaluate` after modifying detection code.
- Pattern validators (e.g., Luhn check for credit cards) must be preserved — they prevent false positives.
- Each pattern in `patterns.ts` has a per-type confidence score. Don't change these without testing impact.
- New patterns need test coverage in `src/tests/`.
- OCR detection is gated by feature flag — respect this boundary.

## Experiment Branch Convention

The `autoresearch/` branch prefix is used for experimental detection improvements. Experiments on this branch follow a try-evaluate-keep/discard loop.
