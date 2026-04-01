# Competitive Research: PII Redaction Tools

Research date: 2026-03-28

## Repos Analyzed

| Project | Language | Stars | Approach | Local? |
|---------|----------|-------|----------|--------|
| [OpenRedaction](https://github.com/sam247/openredaction) | TypeScript | 64 | 570+ regex patterns, context scoring, composable library | Yes |
| [RefactorSecurity/redactor](https://github.com/RefactorSecurity/redactor) | Vanilla JS | 10 | Structure-preserving redaction with realistic replacements | Yes (browser) |
| [doc_redaction](https://github.com/seanpedrick-case/doc_redaction) | Python | 44 | VLM + OCR + NER, Gradio UI, AWS optional | Hybrid |
| [pdf-pii-redaction-tool](https://github.com/manjuraavi/pdf-pii-redaction-tool) | Python | - | Regex + GPT-4 validation/expansion | No (uses OpenAI) |
| [Phileas](https://github.com/philterd/phileas) | Java | 88 | Policy-based, 35 entity types, 8 replacement strategies, HIPAA focus | Mostly (NER is remote) |

---

## Key Findings by Category

### 1. Pattern Coverage Gap

**OpenRedaction has 570+ patterns** organized into:
- `personal.ts`, `contact.ts`, `financial.ts`, `government.ts`, `network.ts`, `digital-identity.ts`
- `international/` — 7 regional files (Middle East, Africa, SE Asia, Eastern Europe, Latin America, Oceania, Central Asia)
- `industries/` — 25 industry files (healthcare: 28 patterns, technology: 32 patterns, legal: 18 patterns, etc.)
- `financial/crypto-extended.ts` — 9 cryptocurrency address patterns

**High-value patterns GoCalma is missing:**
- US SSN (with area code exclusion validation)
- Passport numbers (US, UK, MRZ TD1/TD3 formats)
- UK NINO (MOD-11 checksum)
- NHS Number (weighted MOD-11)
- Driving license numbers (US, UK)
- CVV/CVC codes
- Bank sort codes (UK), routing numbers (US, with ABA checksum)
- Country-specific phone patterns (vs our single generic regex)
- US street addresses, PO Box detection
- US ZIP codes, UK postcodes
- **Technology secrets** — AWS access keys, OpenAI API keys, GitHub tokens, Stripe keys, private keys, SSH keys, DB connection strings, JWT, Bearer tokens (32 patterns)
- Digital identity — social media handles, gaming IDs
- Healthcare — NPI (with Luhn), DEA numbers, MRN, ICD-10/CPT codes
- Financial instruments — ISIN, CUSIP, SEDOL, LEI (with checksums)
- Cryptocurrency addresses — Bitcoin, Ethereum, Solana, + 7 chains

**GoCalma's Swiss-specific advantage:**
- AVS Number (756.XXXX.XXXX.XX) — not in OpenRedaction
- Swiss postal code + city validation with city lookup
- Swiss-style street addresses
- Swiss insurance numbers (HC/KV)
- Swiss ID numbers (CLM, TCK, CH-format)

### 2. Validation & Checksums

OpenRedaction implements **16 validator functions** we're mostly missing:

| Validator | Algorithm | GoCalma Has? |
|-----------|-----------|:---:|
| Luhn (credit cards) | Standard Luhn | Yes |
| IBAN MOD-97 | With country-specific lengths | No |
| SSN exclusion | Rejects 000, 666, 900-999, repeating | No |
| UK NINO | MOD-11 + prefix exclusions | No |
| NHS Number | Weighted MOD-11 | No |
| US Routing | ABA checksum | No |
| Spanish DNI | Modulo-23 check letter | No |
| Italian Codice Fiscale | Odd/even character map | No |
| Dutch BSN | 11-proof checksum | No |
| Polish PESEL | Weighted [1,3,7,9] | No |
| Brazilian CPF/CNPJ | Dual weighted checksums | No |
| DEA Number | DEA-specific checksum | No |
| Indian Aadhaar | Verhoeff checksum | No |

### 3. Context-Aware Confidence Scoring

**OpenRedaction's two-layer context system:**

**Layer 1 — ContextAnalyzer:**
- Extracts 250-char windows before/after each detection
- Infers document type (email, code, chat, document)
- Adjusts confidence: code context -0.15, medical/financial context +0.15, "dear" before NAME +0.15, "the" before NAME -0.2

**Layer 2 — Proximity Rules (18 rules):**
- SSN gets +0.25 if "social security" within 8 words, -0.4 if not
- CREDIT_CARD gets +0.2 if "visa"/"mastercard" within 8 words, -0.35 without
- NAME gets +0.25 if salutation (Mr., Mrs.) within 3 words

**Phileas's approach:**
- `ConfidenceModifier` adjusts scores based on character sequences before/after
- `SensitivityLevel` (OFF, LOW, MEDIUM, HIGH, AUTO) per filter type
- Span disambiguation when same range matches multiple types

**GoCalma comparison:** Our context detection exists but is less systematic. The graduated confidence scoring with both positive indicators and negative penalties is worth adopting.

### 4. Redaction Profiles / Filter Policies

**Phileas's Policy system** is the most sophisticated:
- JSON document defining which entity types to detect and per-type handling
- **Per-type strategies**: Names use `RANDOM_REPLACE`, SSNs use `CRYPTO_REPLACE`, dates use shift
- **Conditional strategies**: Multiple strategies per type, first matching condition wins (e.g., zip codes with population < 20,000 get truncated per HIPAA Safe Harbor)
- **13+ compliance presets** in OpenRedaction: GDPR, HIPAA, CCPA, PCI-DSS, SOC2

**GoCalma currently:** Single `RedactionMode` for all detections. No per-type configuration.

### 5. VLM-Based Detection (Future Direction)

**doc_redaction's approach:**
- VLM receives raw page image and performs OCR + entity understanding simultaneously
- Three prompts: full-page OCR, face detection, signature detection
- All return bounding boxes on normalized 0-999 coordinate scale
- **Hybrid pattern**: PaddleOCR runs first, lines with confidence < 95% get re-submitted to VLM
- Supported models: Qwen3-VL, Qwen3.5, Nanonets-OCR2, PaddleOCR-VL, AWS Bedrock

**Key insight:** Eliminates the OCR-then-NER pipeline for scanned docs. Single model call extracts text, understands layout, and detects visual PII (faces, signatures).

### 6. Per-Page Routing

**doc_redaction's "Efficient OCR" strategy:**
1. First pass: measure selectable word density per page
2. Pages above threshold use text extraction; others use OCR
3. Detect pages with large embedded images (>0.5% area) and force OCR

**GoCalma currently:** Feature-flag gated OCR. Per-page routing would be more accurate than whole-document classification.

### 7. Coordinate Matching Strategies

**pdf-pii-redaction-tool's 4-tier fallback:**
1. Exact match with whitespace variants (5 variants)
2. Word proximity matching — count matching words per line, reconstruct bbox from spans
3. Separator-based splitting — split on `,\n;.-:/` and search fragments independently
4. Digit grouping — extract 3+ digit groups and search individually

**Useful for GoCalma:** Our text-to-coordinate matching could be more robust with these fallback strategies.

### 8. Realistic Synthetic Replacements

**RefactorSecurity/redactor:**
- 1000-word dictionary grouped by character length
- Length-matched replacement with case preservation (ALL_CAPS, TitleCase, lowercase)
- Date jitter preserving temporal proximity (recent stays recent, old stays old)
- Numbers preserve sign, decimal places, exponent notation

**Phileas:**
- 30+ generator classes producing realistic fakes per type
- Consistent anonymization: same input → same output within document
- Format-preserving encryption (FF3-1) as an option

**GoCalma:** Our `synthesizer.ts` could adopt length-matched dictionary replacement and consistent mapping.

### 9. Fuzzy Matching for OCR Errors

**doc_redaction:**
- `CustomWordFuzzyRecognizer` using Levenshtein distance
- Configurable tolerance (0-9 spelling mistakes)
- Handles OCR errors and misspellings in scanned documents

**GoCalma currently:** No fuzzy matching. Relevant for our OCR pipeline.

### 10. Safe Regex Execution

**OpenRedaction:**
- `safeExec()` wraps regex with 100ms timeout and 10,000 match limit
- Prevents ReDoS from user-uploaded documents with adversarial content

**GoCalma currently:** No regex timeout protection.

### 11. Additional Notable Features

| Feature | Source | Description |
|---------|--------|-------------|
| Multi-pass detection | OpenRedaction | High-priority patterns first, lock ranges, then lower-priority on remaining text |
| Explain API | OpenRedaction | Per-detection explanation of why it matched |
| Deterministic mode | OpenRedaction | Same value → same placeholder ID (via hashing) |
| LLM validation | pdf-pii-redaction-tool | Send regex hits to LLM for validation + expansion |
| Face/signature detection | doc_redaction | VLM detects visual PII beyond text |
| Duplicate page detection | doc_redaction | Similarity-based detection of redundant pages |
| XFDF export | doc_redaction | Adobe Acrobat integration for review |
| Learning system | OpenRedaction | Records false positives, auto-adjusts over time |
| Allow/deny lists | doc_redaction, OpenRedaction | User-managed term lists |
| preserveUnredactedPages | Phileas | Skip image conversion for clean pages (optimization) |

---

## Actionable Improvements for GoCalma

### Tier 1 — High Impact, Moderate Effort

1. **IBAN MOD-97 validation** — We have IBAN regex but no checksum. Huge false-positive reduction.
2. **Proximity-based context rules** — Keyword-distance confidence adjustment for all pattern types.
3. **Per-page OCR routing** — Classify each page as text-extractable or needs-OCR instead of whole-document.
4. **Safe regex execution** — Timeout protection (100ms) and match limits per pattern.
5. **Allow/deny lists** — User-managed terms that should never/always be redacted.
6. **preserveUnredactedPages optimization** — Skip pixel-level redaction for pages with no detections.

### Tier 2 — High Impact, Higher Effort

7. **Expanded pattern catalog** — Add US SSN, passport (MRZ), driving license, tech secrets (API keys, tokens), healthcare IDs (NPI, DEA), and broader international phone patterns.
8. **Redaction profiles** — Compliance presets (GDPR, HIPAA, Swiss DPA) with per-type strategy configuration.
9. **Per-type redaction strategies** — Allow different modes per PII type (redact names, hash SSNs, shift dates).
10. **Consistent anonymization in synthesize mode** — Same value always maps to same replacement.
11. **Additional checksum validators** — SSN exclusion, NHS MOD-11, ABA routing, Spanish DNI, etc.

### Tier 3 — Forward-Looking / Exploratory

12. **VLM-based detection** — Single-model OCR + entity detection for scanned documents (when browser WebGPU matures).
13. **Face and signature detection** — Visual PII beyond text.
14. **Fuzzy matching for OCR errors** — Levenshtein distance for deny-list matching in scanned documents.
15. **Explain API** — Per-detection transparency about why it was flagged.
16. **Multi-pass detection** — Priority-ordered pattern execution with range locking.
17. **Coordinate matching fallbacks** — Word proximity matching and separator-based splitting for robust redaction.

---

## GoCalma's Competitive Advantages (to preserve)

- **True browser-native**: No server, no Docker, no Python runtime needed. Unique in this space.
- **Multi-strategy detection**: Regex + NER + OCR + context in a single pipeline. Most competitors use only 1-2 strategies.
- **Pixel-level redaction**: Shared with Phileas and CoverUP, but GoCalma does it in-browser.
- **Reversible redaction with encrypted key files**: Only Presidio and Phileas offer reversibility, and neither with the same UX.
- **Ground-truth evaluation**: `npm run evaluate` with 97.50% recall. doc_redaction (the most mature competitor) has no equivalent.
- **Swiss PII expertise**: AVS, Swiss addresses, cantonal IDs — no competitor matches this.
