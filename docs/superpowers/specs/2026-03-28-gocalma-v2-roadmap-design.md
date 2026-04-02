# GoCalma v2 Roadmap — Design Spec

**Date:** 2026-03-28
**Status:** Draft
**Based on:** Competitive research of OpenRedaction, RefactorSecurity/redactor, doc_redaction, pdf-pii-redaction-tool, Phileas

## Overview

A phased roadmap to make GoCalma the best browser-based PII redaction tool. Organized by architectural layer: foundation hardening, detection engine expansion, pipeline intelligence, user-facing features, and next-gen exploration. European patterns are prioritized throughout; US/international are secondary.

## Guiding Principles

- **Local-first always.** No change may introduce server-side processing or transmit document content.
- **Europe-first, then international.** Swiss > EU > US > rest-of-world for pattern priority.
- **Measurable.** Detection changes must be validated via `npm run evaluate`. Never regress below 97.50% macro recall.
- **Backwards compatible.** Existing behavior is the default. New features are opt-in or additive.
- **Each phase is independently shippable.** No phase depends on a later phase being complete.

---

## Phase 1 — Foundation (Safety & Quick Wins)

**Goal:** Harden what we have. No new features, just making existing code safer and more efficient.

### 1.1 Safe Regex Execution

Wrap all regex pattern matching in `src/core/pii/detector.ts` with a timeout guard and match limit to prevent ReDoS from adversarial or malformed PDF text.

**Implementation:**
- New utility function `safeExec(regex: RegExp, text: string, maxMatches?: number): RegExpMatchArray[]` in a new file `src/core/pii/safe-regex.ts`
- Default match limit: 10,000 matches per pattern per document
- Input text length limit: truncate text blocks over 1MB before regex execution (realistic PDF pages are much smaller)
- All detection paths in `detector.ts` route through `safeExec`
- On limit hit: log a warning, return matches found so far, continue with remaining patterns
- No user-facing error — degraded detection is better than a frozen tab
- Note: true timeout is not feasible in single-threaded browser JS without Web Workers. The match limit and input size cap provide equivalent protection against ReDoS. If finer control is needed later, regex execution can be moved to a Web Worker with `postMessage` timeout.

**Files touched:** `src/core/pii/safe-regex.ts` (new), `src/core/pii/detector.ts`

### 1.2 IBAN MOD-97 Validation

Add a proper IBAN checksum validator to eliminate false positives where random number sequences match the IBAN regex format.

**Implementation:**
- Add `validateIBAN(value: string): boolean` to the existing IBAN pattern's `validator` field in `src/core/pii/patterns.ts`
- Algorithm: rearrange (move first 4 chars to end), convert letters to digits (A=10, B=11...), compute MOD-97, valid if result === 1
- Include a country-code-to-expected-length lookup table for the European countries we support (CH, DE, FR, IT, ES, AT, GB, NL, BE, LU, LI, plus common others)
- Reject IBANs with unknown country codes or wrong length for their country

**Files touched:** `src/core/pii/patterns.ts`

### 1.3 preserveUnredactedPages Optimization

Skip the expensive pixel-level redaction (render-to-image + replace page) for pages that have zero detections.

**Implementation:**
- In `src/core/redaction/service.ts`, before calling the OCR redaction pipeline, partition pages into "has detections" and "no detections" sets
- Only pass pages with detections to `src/core/ocr/ocr-redaction.ts`
- Pages without detections pass through unchanged
- Metadata scrubbing and other document-level operations still apply to all pages

**Files touched:** `src/core/redaction/service.ts`, `src/core/ocr/ocr-redaction.ts`

### 1.4 Allow/Deny Lists

Add user-configurable term lists to the detection pipeline.

**Allow list:**
- Terms that should never be flagged as PII (e.g., company name, public addresses)
- Case-insensitive matching
- Applied as a post-filter: after all detection runs, remove any detection whose text matches an allow-list entry
- Partial match option: if an allow-list term appears as a substring of a detection, remove it

**Deny list:**
- Terms that must always be flagged as PII
- Registered as additional high-confidence (0.95) patterns before the detection pipeline runs
- Each deny-list term creates a simple string-match detection with `source: 'context'` and a user-specified or default `PiiType`

**Storage:** Both lists are string arrays in detection options. UI surfaces them as comma-separated text inputs or a tag-style input in the settings panel. Persisted to localStorage.

**Types:**
- Add `allowList?: string[]` and `denyList?: Array<{ term: string; type?: PiiType }>` to the detection options type in `src/types/domain.ts`

**Files touched:** `src/types/domain.ts`, `src/core/pii/detector.ts`, UI settings component

---

## Phase 2 — Detection Engine (Patterns, Validators, Context)

**Goal:** Significantly expand what GoCalma can detect, reduce false positives with validators, and add systematic context scoring. European patterns are implemented first.

### 2.1 Expanded Pattern Catalog

Add new pattern groups to `src/core/pii/patterns.ts`. Priority order:

**Priority 1 — European (implement first):**
- Country-specific phone patterns: Swiss (+41), German (+49), French (+33), Italian (+39), Spanish (+34), Austrian (+43), UK (+44) — replacing the current single generic regex
- European national IDs: German Personalausweis, French CNI/NIR (INSEE), Italian Codice Fiscale (with checksum), Spanish DNI (with modulo-23), Dutch BSN (11-proof), Austrian Sozialversicherungsnummer
- UK NINO (with MOD-11 checksum + prefix exclusions BG, GB, NK, etc.)
- NHS Number (weighted MOD-11, weights 10..2)
- UK/EU passport number formats
- European driving license formats (where standardized)
- EU VAT numbers (with country-specific validation)

**Priority 2 — US/International (implement second):**
- US SSN (with area code exclusion: reject 000, 666, 900-999, repeating digits)
- US passport (9-digit)
- US driving license (state-specific formats — start with major states)
- US street addresses, PO Box detection
- US ZIP codes, UK postcodes
- Bank routing numbers (US, with ABA checksum)
- Sort codes (UK)
- CVV/CVC (3-4 digit, only flagged when near credit card context)

**Priority 3 — Cross-Domain:**
- Technology secrets: AWS access keys (`AKIA...`), OpenAI API keys (`sk-...`), GitHub tokens (`ghp_...`/`gho_...`), Stripe keys (`sk_live_...`/`pk_live_...`), private keys (PEM header), SSH keys, database connection strings, JWT, Bearer tokens
- Healthcare: NPI (with Luhn), DEA numbers (with DEA checksum), ICD-10/CPT codes
- Financial instruments: ISIN (with Luhn on numeric conversion), CUSIP, SEDOL
- Cryptocurrency: Bitcoin (1/3/bc1 prefixes), Ethereum (0x, 42 chars)
- Digital identity: social media handles (only when in document context, not URLs)

**Pattern shape:** Each pattern follows the existing `PIIPattern` interface — `type`, `regex`, `confidence`, `severity`, optional `validator`, `placeholder`.

**New PII types:** Add new entries to the `PII_TYPES` const array in `src/types/domain.ts` as needed.

**Files touched:** `src/core/pii/patterns.ts`, `src/types/domain.ts`

### 2.2 Checksum Validators

Add validator functions for patterns with verifiable structure. Each validator is a pure function `(value: string) => boolean` attached to the pattern's `validator` field.

**European (implement first):**

| Pattern | Algorithm |
|---------|-----------|
| IBAN | MOD-97 with country lengths (done in Phase 1) |
| French NIR/INSEE | Key formula: 97 - (number MOD 97) |
| Italian Codice Fiscale | Odd/even character map checksum |
| Spanish DNI | Modulo-23 check letter |
| Dutch BSN | 11-proof checksum |
| UK NINO | MOD-11 + prefix exclusions |
| NHS Number | Weighted MOD-11 (weights 10..2) |
| EU VAT | Country-specific algorithms |

**US/International (implement second):**

| Pattern | Algorithm |
|---------|-----------|
| US SSN | Area code exclusion + no repeating digits |
| US Routing | ABA checksum: 3*(d0+d3+d6) + 7*(d1+d4+d7) + (d2+d5+d8) mod 10 |
| NPI | Luhn (reuse existing) |
| DEA | DEA-specific weighted checksum |
| ISIN | Luhn on alpha-to-numeric conversion |

**Files touched:** `src/core/pii/patterns.ts` (validators inline or in a new `src/core/pii/validators.ts` if the file gets too large)

### 2.3 Proximity-Based Context Rules

Add a context scoring layer between raw detection and final output in `detector.ts`.

**Implementation:**
- New file `src/core/pii/context-rules.ts` containing rule definitions
- For each detection, extract a window of text (~8 words / ~50 chars before and after)
- Apply keyword-distance rules that adjust confidence:

| PII Type | Positive Keywords (boost) | Negative Signal (penalty) |
|----------|--------------------------|---------------------------|
| IBAN | "iban", "bank", "konto", "compte", "account" within 8 words → +0.15 | No financial context → -0.2 |
| SSN | "social security", "ssn", "ahv", "avs" within 8 words → +0.25 | Absent → -0.3 |
| Credit Card | "visa", "mastercard", "card", "karte", "carte" within 8 words → +0.2 | Absent → -0.25 |
| Phone | "tel", "phone", "mobile", "fax", "telefon", "natel" within 5 words → +0.15 | — |
| Name/Person | Salutation (Mr., Mrs., Dr., Herr, Frau, Monsieur, Madame) within 3 words → +0.2 | "the", "a", "der", "die", "le", "la" before → -0.15 |
| Email | "email", "e-mail", "mail", "kontakt", "contact" within 5 words → +0.1 | — |
| Address | "address", "adresse", "strasse", "rue", "via" within 5 words → +0.15 | — |

- Domain vocabulary detection: count medical/financial/legal/technical terms on the page. If 3+ terms from a domain, boost matching PII types by +0.1.
- Multilingual keywords for CH/DE/FR/IT/ES context.
- Configurable minimum confidence threshold (default 0.4) — detections below are dropped.

**Files touched:** `src/core/pii/context-rules.ts` (new), `src/core/pii/detector.ts`

### 2.4 Multi-Pass Detection

Reorder detection to run in priority passes to prevent pattern overlap conflicts.

**Implementation:**
- Assign each pattern a `priority` field (1 = highest, 3 = lowest)
- Priority 1: Patterns with validators (credit cards with Luhn, IBANs with MOD-97, SSN with exclusion rules) — highest confidence
- Priority 2: Patterns with context rules (phones, emails, addresses, names) — medium confidence
- Priority 3: Generic patterns (number sequences, dates) — lowest confidence
- After each pass, lock the matched character ranges (start/end indices)
- Subsequent passes skip any text within locked ranges
- Deduplication runs after all passes complete

**Files touched:** `src/core/pii/detector.ts`

---

## Phase 3 — Pipeline Intelligence (OCR, Matching, Fuzzy)

**Goal:** Make the processing pipeline smarter about different page types and more robust at mapping detections to PDF coordinates.

### 3.1 Per-Page OCR Routing

Replace the binary whole-document OCR feature flag with per-page classification.

**Implementation:**
- After text extraction via `pdfjs-dist` in `src/core/pdf/extractor.ts`, compute a `wordDensity` score per page (selectable word count)
- New function `classifyPage(page: ExtractedPage): 'text' | 'ocr'` in `src/core/ocr/ocr-detector.ts`
- Classification rules:
  - Word count >= 20 → `'text'` (use existing text extraction)
  - Word count < 20 → `'ocr'` (run tesseract.js)
  - Page has embedded image covering > 50% of page area → `'ocr'` regardless of word count
- The OCR feature flag remains as a global override (if off, no pages get OCR'd)
- Detection pipeline processes text-pages and OCR-pages separately, then merges results

**Files touched:** `src/core/pdf/extractor.ts`, `src/core/ocr/ocr-detector.ts`, `src/core/pii/detector.ts`

### 3.2 Coordinate Matching Fallbacks

Add fallback tiers to the detection-to-bounding-box mapping when exact text search on a PDF page fails.

**Implementation:**
- New file `src/core/pdf/coordinate-matcher.ts`
- Tier 1: **Exact match** (current behavior) — direct text search on page
- Tier 2: **Whitespace-normalized** — collapse multiple spaces, remove soft hyphens, try up to 5 variants
- Tier 3: **Word proximity** — for multi-word detections, find lines containing 2+ matching words, reconstruct bounding box from the span of matched words
- Tier 4: **Fragment match** — split detection text on delimiters (`,`, `\n`, `;`, `-`, `/`) and search for fragments > 3 chars independently
- Each tier returns a confidence score. Higher tiers get lower confidence. The UI can optionally indicate approximate matches.
- Fall through tiers in order; stop at first match.

**Files touched:** `src/core/pdf/coordinate-matcher.ts` (new), integration into existing redaction pipeline

### 3.3 Fuzzy Matching for OCR Errors

Add Levenshtein-distance matching for deny-list terms when processing OCR'd text.

**Implementation:**
- New utility `fuzzyMatch(term: string, text: string, maxDistance: number): {index: number, length: number}[]` in `src/core/pii/fuzzy-match.ts`
- Default max distance: 2 character edits
- Only applies to deny-list terms (Phase 1.4) when processing OCR-sourced text
- Regex patterns are unaffected (they are exact by nature)
- Common OCR error pairs for weighting: `l`/`1` = 0.5 distance, `O`/`0` = 0.5 distance, `rn`/`m` = 0.5 distance
- Detections from fuzzy matching get a confidence penalty proportional to edit distance

**Files touched:** `src/core/pii/fuzzy-match.ts` (new), `src/core/pii/detector.ts`

---

## Phase 4 — User-Facing Features (Profiles, Strategies, Transparency)

**Goal:** Give users more control over redaction behavior and more visibility into why detections were flagged.

### 4.1 Redaction Profiles / Presets

A profile is a JSON-serializable configuration object that bundles detection and redaction settings.

**Profile type:**
```typescript
interface RedactionProfile {
  name: string;
  description: string;
  enabledTypes: PiiType[];
  perTypeStrategy: Partial<Record<PiiType, RedactionMode>>;
  defaultStrategy: RedactionMode;
  confidenceThreshold: number;
  allowList: string[];
  denyList: Array<{ term: string; type?: PiiType }>;
}
```

**Built-in presets (priority order — European first):**
1. **Swiss DPA** — AVS, Swiss addresses, IBAN, European phones, names, emails. Default strategy: `redact`.
2. **EU GDPR** — Broad European PII coverage, all EU national ID formats. Conservative threshold (0.4).
3. **Healthcare** — Names, dates, addresses, insurance numbers, patient IDs, medical identifiers. Aligns with HIPAA Safe Harbor where applicable.
4. **Financial / PCI-DSS** — Credit cards, IBANs, account numbers, routing numbers, CVV.
5. **Full Scan** — Everything enabled (current default behavior). Threshold 0.3.

**Custom profiles:** Users can duplicate a preset, modify it, and save to localStorage. Custom profiles appear alongside presets in the UI dropdown.

**Files touched:** `src/types/domain.ts`, new `src/core/profiles/` directory with `presets.ts` and `profile-manager.ts`, UI profile selector component

### 4.2 Per-Type Redaction Strategies

Extend the redaction pipeline to support different `RedactionMode` per PII type.

**Implementation:**
- `RedactionProfile.perTypeStrategy` maps specific PII types to modes
- `RedactionProfile.defaultStrategy` applies to types not in the map
- Example Swiss DPA profile:
  - Names → `redact` (full replacement: `[PERSON_1]`)
  - Dates → `mask` (partial: `**.**.1990`)
  - IBANs → `mask` (show last 4: `CH** **** **** ***3829`)
  - Emails → `hash` (consistent pseudonym)
  - Everything else → `redact`
- `src/core/redaction/token-service.ts` already supports all modes — it just needs to receive a per-detection mode instead of a global one
- The review UI shows which mode will be applied per detection

**Files touched:** `src/core/redaction/token-service.ts`, `src/core/redaction/service.ts`, `src/types/domain.ts`

### 4.3 Consistent Anonymization in Synthesize Mode

When using `synthesize` mode, ensure the same input value always produces the same synthetic replacement within a document.

**Implementation:**
- Add a document-scoped `Map<string, string>` cache in `src/core/redaction/synthesizer.ts`
- Key: normalized original text (lowercase, trimmed)
- Value: the generated synthetic replacement
- Before generating a new replacement, check the cache
- "Dr. Martin Muller" appearing 5 times → same fake name each time
- Cache is per-redaction-session (not persisted)

**Files touched:** `src/core/redaction/synthesizer.ts`

### 4.4 Explain API (Detection Transparency)

Add an optional explanation to each detection describing why it was flagged.

**Implementation:**
- Add `explain?: string` field to the `Detection` type in `src/types/domain.ts`
- Built during detection from:
  - Which pattern matched (pattern name/type)
  - Whether a validator confirmed it (e.g., "MOD-97 checksum valid")
  - Which context rules fired and their confidence adjustments
  - Final confidence calculation breakdown
- Example: `"Matched IBAN pattern, MOD-97 checksum valid, 'Bankkonto' found within 5 words (+0.15), final confidence: 0.92"`
- Surfaced in the review UI as a tooltip or expandable row detail
- Only populated when detections are generated; not stored in key files

**Files touched:** `src/types/domain.ts`, `src/core/pii/detector.ts`, `src/core/pii/context-rules.ts`, review UI component

---

## Phase 5 — Next-Gen (Exploratory)

**Goal:** Research forward-looking capabilities. These are investigation spikes with go/no-go decisions, not committed features.

### 5.1 VLM-Based Detection (Research Spike)

Investigate running a small Vision Language Model in-browser via WebGPU + Transformers.js to detect PII directly from page images.

**Evaluation criteria:**
- Can a small VLM (Qwen2.5-VL-2B or similar) run in-browser via WebGPU?
- Latency per page — is it under 10 seconds for a typical document page?
- Detection quality vs current OCR + regex + NER pipeline on ground-truth scanned samples
- Memory footprint — does it work on a typical laptop (8GB RAM)?

**Hybrid approach to evaluate:** Run fast OCR (tesseract.js) first for baseline, then re-submit low-confidence regions to VLM for refinement. This balances speed and accuracy.

**Output:** Benchmark report. Go/no-go decision for integration. If go, design the integration as a separate spec.

### 5.2 Face and Signature Detection

If VLM proves viable (5.1), add detection of faces and handwritten signatures in document images.

**Fallback if VLM not viable:** Evaluate lightweight alternatives:
- Face detection via a small ONNX model (e.g., BlazeFace, ~200KB) running in WebAssembly
- Signature detection via edge/stroke density heuristics

**Output:** Feasibility assessment. If viable, integrate as new detection sources (`source: 'visual'`).

### 5.3 WebGPU Acceleration for NER

Benchmark Transformers.js NER inference with WebGPU backend vs current WebAssembly:
- Speed improvement on typical documents (1-page, 5-page, 20-page)
- Browser support matrix (Chrome 113+, Firefox behind flag, Safari experimental)
- Whether faster NER enables new UX patterns (real-time detection during scroll)

**Output:** Benchmark data. If significant speedup (>2x), switch default backend with WebAssembly fallback.

### 5.4 PII-Specific Fine-Tuned NER Models

Evaluate PII-specific models from Hugging Face against our current general NER model:
- Compare recall/precision on ground-truth
- Model size and browser loading time
- Multilingual support (must cover EN, DE, FR, IT, ES)

**Output:** Comparison table. If a model is strictly better, swap in. If trade-offs exist, offer as user option.

---

## Success Metrics

| Phase | Metric | Target |
|-------|--------|--------|
| 1 | No regex pattern produces more than 10,000 matches on any document | 100% |
| 1 | IBAN false positive rate | < 5% (down from current ~20-30%) |
| 1 | Page redaction time for documents with sparse detections | < 50% of current |
| 2 | Macro recall on ground-truth | >= 97.50% (maintain or improve) |
| 2 | False positive rate on non-PII text | Measurably lower than current |
| 3 | Mixed text+scanned PDFs handled without user config | Yes |
| 3 | Coordinate match rate for detected PII | > 95% |
| 4 | User can select and apply a profile in < 3 clicks | Yes |
| 5 | VLM feasibility assessment complete | Go/no-go decision documented |

## Non-Goals

- Server-side processing of any kind
- Cloud AI/LLM integration for detection
- Real-time collaborative redaction
- Batch processing of multiple documents simultaneously (may come later)
- Mobile/tablet optimization
- Support for non-PDF document types (DOCX, XLSX)

## Changelog

Maintain a `CHANGELOG.md` at the project root documenting every improvement as it ships. This serves as the jury-facing narrative of what was built and why.

**Format:** Group entries by phase. Each entry includes:
- What changed (one-line summary)
- Why it matters (user/security/accuracy impact)
- Measurable result where applicable (e.g., "IBAN false positives reduced from ~25% to <5%")

**Example:**
```markdown
## Phase 1 — Foundation
- **Safe regex execution**: Added match limits and input size caps to prevent browser freezes on adversarial documents
- **IBAN MOD-97 validation**: Checksum verification with country-specific length tables reduces IBAN false positives from ~25% to <5%
- **Unredacted page optimization**: Pages without detections skip pixel-level redaction — 2-3x faster on documents with sparse PII
- **Allow/deny lists**: Users can whitelist company names and force-flag custom terms
```

Update the changelog after each completed sub-task, not just at the end of a phase. This keeps it accurate and avoids forgetting details.

## Testing Strategy

- All new patterns get unit tests in `src/tests/patterns.test.ts`
- All new validators get dedicated test cases with known-valid and known-invalid inputs
- Context rules get tests with synthetic text blocks
- `npm run evaluate` after every detection change — never ship a regression
- New e2e test for profile selection and per-type strategy application
- Phase 5 research spikes produce benchmark reports, not shipping code
