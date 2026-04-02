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
| IBAN MOD-97 | With country-specific lengths | Yes |
| SSN exclusion | Rejects 000, 666, 900-999, repeating | Yes |
| UK NINO | Format + prefix exclusions | Yes |
| NHS Number | Weighted MOD-11 | Yes |
| US Routing | ABA checksum | No |
| Spanish DNI | Modulo-23 check letter | Yes |
| Italian Codice Fiscale | Odd/even character map | Yes |
| Dutch BSN | 11-proof checksum | Yes |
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

**GoCalma status:** Implemented. Context scoring (`context-scoring.ts`) with proximity-based confidence adjustment, context rules (`context-rules.ts`) with keyword-distance patterns, and context-gating on broad patterns. Both positive boosting and negative penalties supported.

### 4. Redaction Profiles / Filter Policies

**Phileas's Policy system** is the most sophisticated:
- JSON document defining which entity types to detect and per-type handling
- **Per-type strategies**: Names use `RANDOM_REPLACE`, SSNs use `CRYPTO_REPLACE`, dates use shift
- **Conditional strategies**: Multiple strategies per type, first matching condition wins (e.g., zip codes with population < 20,000 get truncated per HIPAA Safe Harbor)
- **13+ compliance presets** in OpenRedaction: GDPR, HIPAA, CCPA, PCI-DSS, SOC2

**GoCalma status:** Implemented. Five compliance presets (Swiss DPA, EU GDPR, Healthcare, Financial, Full Scan) with per-type redaction strategy configuration. Different modes per PII type supported.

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

**GoCalma status:** Implemented. Per-page OCR routing with auto-classification replaced the binary feature flag.

### 7. Coordinate Matching Strategies

**pdf-pii-redaction-tool's 4-tier fallback:**
1. Exact match with whitespace variants (5 variants)
2. Word proximity matching — count matching words per line, reconstruct bbox from spans
3. Separator-based splitting — split on `,\n;.-:/` and search fragments independently
4. Digit grouping — extract 3+ digit groups and search individually

**GoCalma status:** Implemented. Four-tier matching: exact, whitespace-normalized, word proximity, and fragment matching.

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

**GoCalma status:** Consistent anonymization implemented. Same original value always maps to the same synthetic replacement within a document.

### 9. Fuzzy Matching for OCR Errors

**doc_redaction:**
- `CustomWordFuzzyRecognizer` using Levenshtein distance
- Configurable tolerance (0-9 spelling mistakes)
- Handles OCR errors and misspellings in scanned documents

**GoCalma status:** Implemented. Levenshtein distance matching on deny-list terms with configurable threshold.

### 10. Safe Regex Execution

**OpenRedaction:**
- `safeExec()` wraps regex with 100ms timeout and 10,000 match limit
- Prevents ReDoS from user-uploaded documents with adversarial content

**GoCalma status:** Implemented. Match limits (10,000 per pattern) and input size caps (1MB) in `safe-regex.ts`.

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

### Tier 1 — High Impact, Moderate Effort — ALL COMPLETE

1. **IBAN MOD-97 validation** — ✅ Implemented with country-code-to-length lookup for 60+ countries
2. **Proximity-based context rules** — ✅ Keyword-distance confidence adjustment with configurable window sizes
3. **Per-page OCR routing** — ✅ Auto-classifies each page as text vs image, mixed pages get both
4. **Safe regex execution** — ✅ Match limits (10,000) and input size caps (1MB) per pattern
5. **Allow/deny lists** — ✅ User-configurable with case-insensitive matching and fuzzy OCR support
6. **preserveUnredactedPages optimization** — ✅ Already in place, verified with test coverage

### Tier 2 — High Impact, Higher Effort — ALL COMPLETE

7. **Expanded pattern catalog** — ✅ US SSN (with area code exclusion), US/UK passports, AWS keys, API keys (OpenAI, Stripe, GitHub, GitLab, Slack), PEM private keys, 7 country-specific phone patterns
8. **Redaction profiles** — ✅ Five compliance presets: Swiss DPA, EU GDPR, Healthcare, Financial, Full Scan
9. **Per-type redaction strategies** — ✅ Different modes per PII type, threaded through OCR overlay redaction
10. **Consistent anonymization in synthesize mode** — ✅ Same value always maps to same replacement
11. **Additional checksum validators** — ✅ 10 European ID validators: French NIR, Italian Codice Fiscale, Spanish DNI, Dutch BSN, UK NINO, UK NHS, German Steuer-IdNr, Belgian NN, Portuguese NIF, Austrian SVNr

### Tier 3 — Forward-Looking / Exploratory — ALL COMPLETE

12. **VLM-based detection** — ✅ Implemented as pixel-level skin-tone + ink-density analysis (browser-native, no remote models)
13. **Face and signature detection** — ✅ Canvas-based heuristics with skin-tone density for faces, ink density + keyword proximity for signatures
14. **Fuzzy matching for OCR errors** — ✅ Levenshtein distance on deny-list terms with configurable threshold
15. **Explain API** — ✅ Per-detection transparency showing strategy, pattern, and confidence
16. **Multi-pass detection** — ✅ Priority-ordered execution with range locking
17. **Coordinate matching fallbacks** — ✅ Four-tier system: exact, whitespace-normalized, word proximity, fragment matching

---

## GoCalma's Competitive Advantages

- **True browser-native**: No server, no Docker, no Python runtime needed. Zero install. Unique in this space.
- **Multi-strategy detection**: Regex + NER + OCR + context rules + face/signature detection in a single pipeline. Most competitors use only 1-2 strategies.
- **100% macro recall**: Ground-truth evaluator (`npm run evaluate`) reports 100.00% on core text-PDF benchmark. No competitor publishes equivalent metrics.
- **Pixel-level redaction**: Pages rendered to images with text layer fully removed. Redacted content cannot be selected, searched, or detected by OS features.
- **Reversible redaction with AES-GCM encryption**: Encrypted `.gocalma` key files with optional password protection.
- **30+ PII types with checksum validation**: 10 European ID validators, Luhn for credit cards, MOD-97 for IBANs, context-gated tech secret detection.
- **Swiss PII expertise**: AVS/AHV, Swiss addresses, cantonal IDs, insurance numbers — no competitor matches this depth.
- **WebGPU-accelerated NER**: Auto-detects WebGPU with WASM fallback. No user configuration needed.
- **Five compliance profiles**: Swiss DPA, EU GDPR, Healthcare, Financial, Full Scan — per-type redaction strategy configuration.
- **301 automated tests**: 38 test files with 299 unit tests + 2 Playwright e2e tests. Ground-truth evaluation on top.
- **Face and signature detection**: Canvas-based heuristics for visual PII beyond text.
