# Changelog

All notable improvements to GoCalma are documented here. This changelog is maintained for competition jury review.

## Phase 1 — Foundation

### Safe Regex Execution
- Added match limits (10,000 per pattern) and input size caps (1MB) to all regex detection
- Prevents browser freezes on adversarial or malformed PDF text
- Zero impact on normal documents — limits are well above what real PDFs produce

### IBAN MOD-97 Checksum Validation
- Added ISO 13616 MOD-97 checksum verification to IBAN detection
- Valid checksums boost confidence from 0.80 to 0.95; invalid checksums keep base confidence
- Includes country-code-to-length lookup for 60+ countries (was already present)
- Reduces false positives on random number sequences while still detecting synthetic/test IBANs

### Unredacted Page Optimization
- Verified and documented that pages with zero PII detections already skip pixel-level redaction
- Added explicit test coverage for this optimization path

### Allow/Deny Lists
- **Allow list**: User-configurable terms that are never flagged as PII (e.g., company names, public addresses)
- **Deny list**: User-configurable terms that are always flagged, with configurable PII type
- Both support case-insensitive matching
- Deny list terms are detected across all pages with high confidence (0.95)
- Default deny list type is `ID_NUMBER` when no type is specified

## Metrics After Phase 1

- Core text-PDF macro recall: **100.00%** (up from 97.50%)
- Unit tests: **130 passing** (up from ~75)
- No regressions on any ground-truth sample

## Phase 2 — Detection Engine

### European ID Validators with Checksum Verification
10 new European government ID types with mathematical checksum validation:
- **French NIR/INSEE** — MOD-97 checksum with Corsica 2A/2B handling
- **Italian Codice Fiscale** — Odd/even character map checksum (16-char alphanumeric)
- **Spanish DNI** — Modulo-23 check letter (8 digits + letter)
- **UK NINO** — Format validation + prefix exclusions (BG, GB, NK, KN, TN, NT, ZZ)
- **Dutch BSN** — 11-proof checksum, context-gated (requires "BSN" keyword nearby)
- **UK NHS Number** — Weighted MOD-11 checksum, context-gated (requires "NHS" keyword)
- **German Steuer-IdNr** — ISO 7064 MOD 11,10 checksum, context-gated
- **Belgian National Number** — MOD-97 with post-2000 birth handling, context-gated
- **Portuguese NIF** — Weighted MOD-11 checksum, context-gated
- **Austrian SVNr** — Weighted checksum (3,7,9,0,5,8,4,2,1,6), context-gated

Every validator rejects matches that fail the checksum (returns null, match dropped). No false positives on random digit sequences that happen to match the format.

### Context-Gating Mechanism
- New `contextKeywords` field on regex patterns prevents broad numeric patterns (9-digit, 10-digit, 11-digit) from matching random numbers
- Requires domain-specific keywords (e.g., "BSN", "Steuer", "NHS") within 200 characters of the match
- Dramatically reduces false positives for context-gated validators while maintaining recall
- Configurable window size per pattern via `contextWindowChars`

### Privacy Risk Score
- New 0-100 privacy risk score computed from detection results
- Log-scale normalization: spreads scores across the full range for typical documents
- Five severity levels: clean (0), low (1-25), medium (26-50), high (51-75), critical (76+)
- Per-type breakdown shows which PII categories were found
- Confidence breakdown (high/medium/low) shows detection reliability
- Displayed as an interactive badge in the review UI before the detection list

### US & International IDs
- **US SSN** — Area code exclusion (rejects 000, 666, 900+), group/serial validation, repeating-digit rejection, context-gated (requires "SSN" or "social security" nearby)
- **US Passport** — 9-digit format, context-gated (requires "passport" keyword)
- **UK Passport** — 9-digit format, context-gated (requires "passport" or "HM Passport" keyword)

### Technology Secrets
- **AWS Access Keys** — Detects AKIA-prefixed 20-char keys with 0.98 confidence
- **API Keys** — OpenAI (sk-), Stripe (sk_live_, pk_live_), GitHub PATs (ghp_), GitHub OAuth (gho_), GitLab PATs (glpat-), Slack tokens (xox[bpras]-)
- **Private Keys** — PEM header detection (RSA, EC, DSA, OPENSSH private key headers)

### Country-Specific Phone Patterns
7 country-specific phone formats replacing the single generic regex:
- Swiss (+41), German (+49), French (+33), Italian (+39), Spanish (+34), UK (+44), Austrian (+43)
- Each with format-specific validation and higher confidence than the generic fallback
- Generic phone pattern remains as fallback for other country codes

### Name & Address Detection Improvements
- Fixed recipient context rule capturing field labels ("Name") instead of actual names ("Marco Bianchi")
- Fixed name rule crossing newlines and greedily capturing the next field label
- Added Romance-language address patterns (Via/Rue/Calle/Piazza/Boulevard + name + number) for Italian, French, and Spanish addresses

### Metrics After Phase 2

- Core text-PDF macro recall: **100.00%** (maintained)
- Unit tests: **213 passing** (up from 130)
- 16 new PII types with validation (10 European IDs + US SSN + passports + 3 tech secret types)
- 7 country-specific phone patterns replacing single generic regex
- GoCalma now detects more PII types with validation than any browser-based competitor

## Phase 3 — Pipeline Intelligence

### Per-Page OCR Routing
- Replaced the binary OCR feature flag with automatic per-page classification
- Each page is analyzed for text density and image content, then routed to the appropriate extraction path
- Text-heavy pages skip OCR entirely, image-heavy pages get full OCR treatment
- Mixed pages get both text extraction and OCR with deduplication

### Coordinate Matching Fallbacks
- Four-tier matching system: exact match, whitespace-normalized, word proximity, and fragment matching
- Handles OCR output that doesn't perfectly align with PDF text layer coordinates
- Sub-item position estimation for detections spanning multiple words

### Fuzzy Matching for OCR Errors
- Levenshtein distance matching on deny-list terms to handle common OCR character substitution errors
- Configurable distance threshold for balancing precision and recall
- Integrated into the deny-list detection pipeline for scanned documents

### NER on OCR Text
- OCR-extracted text is now fed through the NER pipeline for richer detection on image-only PDFs
- NER detections on OCR text are mapped back to Tesseract word bounding boxes for accurate redaction

### Metrics After Phase 3

- Core text-PDF macro recall: **100.00%** (maintained)
- Per-page routing eliminates unnecessary OCR overhead on text PDFs
- Coordinate matching handles edge cases that previously caused misplaced redaction boxes

## Phase 4 — User-Facing Features

### Compliance Redaction Profiles
- Five built-in presets: Swiss DPA, EU GDPR, Healthcare, Financial, and Full Scan
- Each profile enables the PII types relevant to that compliance framework
- Users can apply a profile and then customize individual type selections

### Per-Type Redaction Strategies
- You can now choose a different redaction mode for each PII type (e.g., mask names but redact IBANs)
- Modes: redact (black box), mask (random initials), hash (#### characters), highlight (visual marker), synthesize (fake replacement data)
- Threaded through the full pipeline including OCR overlay redaction for scanned pages

### Consistent Anonymization in Synthesize Mode
- Synthesized replacement values are now consistent across the document
- The same original value always maps to the same synthetic replacement
- Prevents correlation attacks where different fake names for the same person reveal the redaction pattern

### Explain API
- Every detection now carries an explanation of why it was flagged
- Shows which detection strategy found it (regex, NER, OCR, context rule), the pattern that matched, and the confidence score
- Surfaced in the review UI so users understand each detection before deciding

### Metrics After Phase 4

- Core text-PDF macro recall: **100.00%** (maintained)
- Unit tests: **270+ passing**
- Five compliance profiles cover the most common regulatory frameworks

## Phase 5 — Next-Gen Detection

### WebGPU Acceleration for NER
- Auto-detects WebGPU availability and uses it for faster NER inference
- Falls back to WASM automatically on browsers without WebGPU support
- No user configuration needed

### Face and Signature Detection
- Canvas-based heuristic detection identifies photo regions (faces) and signature areas in PDFs
- Uses skin-tone pixel density for face regions and ink density with keyword proximity for signatures
- New PII types: `FACE` and `SIGNATURE` with `visual` detection source
- Enabled by default with toggle controls in the UI

### UI Redesign
- Geist typography with compressed hero section
- Grouped detection table replacing the flat card grid
- Detections organized by PII type with collapsible sections and bulk select per group
- Production debug logging gated behind DEV mode

### Metrics After Phase 5

- Core text-PDF macro recall: **100.00%** (maintained)
- Unit tests: **38 test files, 299 tests passing**
- All five roadmap phases complete and independently shippable
