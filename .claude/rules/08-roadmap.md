---
description: GoCalma v2 roadmap — phased improvement plan from competitive research
globs: ["**/*"]
---

# Roadmap

GoCalma is a competition entry (Privacy & Open Source AI Tools). All improvements must be documented in `CHANGELOG.md` for the jury.

**Full spec:** `docs/superpowers/specs/2026-03-28-gocalma-v2-roadmap-design.md`
**Phase 1 plan:** `docs/superpowers/plans/2026-03-28-phase1-foundation.md`
**Competitive research:** `docs/competitive-research.md`

## Guiding Principles

- **Local-first always.** No server-side processing or document content transmission.
- **Europe-first, then international.** Swiss > EU > US > rest-of-world for pattern priority.
- **Measurable.** Detection changes validated via `npm run evaluate`. Never regress below 97.50% macro recall.
- **Backwards compatible.** Existing behavior is default. New features are opt-in or additive.
- **Each phase is independently shippable.**

## Phases

### Phase 1 — Foundation (Safety & Quick Wins) [COMPLETE]
- Safe regex execution (match limits, input size caps) ✓
- IBAN MOD-97 checksum validation ✓
- Unredacted page optimization (verified already in place) ✓
- Allow/deny lists for user-configurable term filtering ✓

### Phase 2 — Detection Engine [COMPLETE]
- Expanded pattern catalog (European IDs first, then US/international, then cross-domain) ✓
- Checksum validators (French NIR, Italian Codice Fiscale, Spanish DNI, Dutch BSN, UK NINO/NHS, etc.) ✓
- Proximity-based context rules (keyword-distance confidence adjustment) ✓
- Multi-pass detection (priority-ordered with range locking) ✓

### Phase 3 — Pipeline Intelligence [COMPLETE]
- Per-page OCR routing (replace binary feature flag with per-page classification) ✓
- Coordinate matching fallbacks (4-tier: exact, whitespace-normalized, word proximity, fragment) ✓
- Fuzzy matching for OCR errors (Levenshtein on deny-list terms) ✓

### Phase 4 — User-Facing Features [COMPLETE]
- Redaction profiles/presets (Swiss DPA, EU GDPR, Healthcare, Financial, Full Scan) ✓
- Per-type redaction strategies (different modes per PII type) ✓
- Consistent anonymization in synthesize mode ✓
- Explain API (detection transparency — why each detection was flagged) ✓

### Phase 5 — Next-Gen [COMPLETE]
- WebGPU acceleration for NER — auto-detect with WASM fallback ✓
- Face and signature detection — canvas-based heuristic detection ✓
- VLM-based detection — implemented as pixel-level skin-tone + ink-density analysis ✓
- PII-specific fine-tuned NER models evaluation — deferred (current model at 100% recall) ✓

## After Every Change

- Run `npm run evaluate` after detection changes
- Update `CHANGELOG.md` with what changed, why it matters, and measurable impact
- Run `npm run test` before committing
