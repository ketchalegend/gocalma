# GoCalma Competition Refinement — Design Spec

**Date**: 2026-03-26
**Deadline**: 2026-04-02
**Goal**: Refine GoCalma to win the next round of the Privacy & Open Source AI Tools competition by improving detection accuracy, security depth, and feature breadth — while preserving the browser-only, zero-install advantage.

## Context

GoCalma was selected for the next competition round. Four competitors are also advancing:
- **alallaqi/go-calma-redact** (Python/Streamlit) — 9 NER backends, LLM verification, 7 redaction modes
- **Aqta-ai/bounds** (React/TS, browser-only) — closest competitor, risk scoring, name propagation, audit trail
- **kilchwein/Redactly** (Python/FastAPI) — three-tier detection, priority merge, dynamic confidence

GoCalma and bounds are the only browser-only solutions, matching the spec's preferred JS/TS stack. GoCalma leads on measured recall (97.5%) and test coverage (75 unit + 2 E2E). Key gaps: limited redaction modes, no password-protected key files, missing detection patterns, no risk scoring or audit trail.

## 1. New Redaction Modes

### 1.1 RedactionMode Type

Add to `domain.ts`:

```typescript
export type RedactionMode = 'redact' | 'mask' | 'hash' | 'highlight' | 'synthesize';
```

### 1.2 Mode Behavior

| Mode | Visual (PDF) | Text Replacement | Example |
|------|-------------|------------------|---------|
| **redact** (existing) | Black rectangle | `[PERSON_001]` | ████████ |
| **mask** | Grey rectangle with masked text | `M*** M*****` | Per word: first char visible + asterisks for remaining chars. Preserves word count and approximate length. |
| **hash** | Dark rectangle with truncated hash | `#a3f9b2` | HMAC-SHA256 with per-document random salt, first 6 hex chars. Same input produces same hash within one document. |
| **highlight** | Yellow semi-transparent overlay | Original text unchanged | For audit/review before real redaction |
| **synthesize** | Colored rectangle with fake value | `Anna Schmidt` | Type-aware fake data from hardcoded pools |

### 1.3 Implementation

- `TokenService` gains a `transformValue(mode: RedactionMode, detection: Detection): string` method that dispatches per mode.
- `pdf-redactor.ts` maps mode to rectangle color and opacity:
  - `redact`: black, opacity 1.0
  - `mask`: dark grey, opacity 1.0, overlay masked text
  - `hash`: dark blue, opacity 1.0, overlay hash
  - `highlight`: yellow, opacity 0.3
  - `synthesize`: teal, opacity 1.0, overlay fake value
- New file `src/core/redaction/synthesizer.ts` contains hardcoded pools of fake Swiss/European data:
  - Names (first/last, gender-neutral), addresses (real Swiss cities + fake street numbers), IBANs (valid format, fake digits), phone numbers, emails, dates, patient IDs, insurance numbers.
  - Pool selection is deterministic per token counter (reproducible output).
- `createRedactionPackage` accepts `RedactionMode` parameter.
- Key file always stores original values regardless of mode — un-redaction works the same.

## 2. Detection Improvements

### 2.1 New Regex Patterns

Add to `patterns.ts`:

| Pattern | Type | Confidence | Notes |
|---------|------|-----------|-------|
| Credit card (Visa/MC/Amex/Discover) | `CREDIT_CARD` | 0.80 base, 0.95 with Luhn | 13-19 digits with common separators |
| Date of birth (standalone) | `DATE_OF_BIRTH` | 0.50 base, 0.90 with context label | `DD.MM.YYYY`, `YYYY-MM-DD`, `DD/MM/YYYY` |
| Swiss postal code + city | `ADDRESS` | 0.85 | `\b\d{4}\s+[A-ZÀ-Ý][a-zà-ÿ]{2,}\b` with Swiss city lookup |
| German written dates | `DATE_OF_BIRTH` | 0.70 | `14. Juli 1991`, `3. März 2024` |
| Zugangscode / access codes | `ID_NUMBER` | 0.90 | Alphanumeric codes on Swiss government letters |
| Masked credit card | `CREDIT_CARD` | 0.85 | `**** **** **** 1234` partial numbers |
| IPv4 address | `IP_ADDRESS` | 0.90 | Standard dotted quad |

### 2.2 New PII Types

Add to `PII_TYPES` in `domain.ts`:

```typescript
'CREDIT_CARD'
'IP_ADDRESS'
```

### 2.3 Luhn Validator

Add a `luhnCheck(digits: string): boolean` utility used by credit card pattern to adjust confidence dynamically.

### 2.4 Dynamic Confidence Scoring

Post-match validation adjusts confidence:
- Credit cards: 0.80 → 0.95 if Luhn-valid
- Phone numbers: 0.75 → 0.90 if international format (`+41`, `+49`, etc.)
- Dates: 0.50 → 0.90 if preceded by context label (Geburtsdatum, DOB, etc.)

### 2.5 Name Propagation

After all detection strategies complete, collect confirmed PERSON detections with confidence >= 0.85. For each confirmed name, scan all pages for bare occurrences of that exact text string. Add matches as PERSON detections with confidence 0.82 and source `context`.

This catches surnames that appear without context clues on later pages (technique borrowed from bounds).

### 2.6 Swiss City Lookup for Postal Codes

Maintain a hardcoded set of ~50 major Swiss cities. When a 4-digit number is followed by a known city name, classify as ADDRESS with high confidence. Without city match, skip (avoids false positives on random 4-digit numbers).

## 3. Security Enhancements

### 3.1 Password-Protected Key Files

**Key derivation**: PBKDF2-HMAC-SHA256, 600,000 iterations, random 16-byte salt via Web Crypto API.

**Key file format v1.2.0** — new fields:

```typescript
interface KeyFilePayload {
  version: '1.0.0' | '1.1.0' | '1.2.0';
  algorithm: 'AES-GCM';
  passwordProtected?: boolean;      // NEW
  salt?: string;                     // NEW — base64-encoded 16-byte salt
  // ... existing fields
}
```

**Flow**:
- Export: user optionally enters a password. If provided, derive a wrapping key via PBKDF2, encrypt the `keyMaterial` field with it before storing. Set `passwordProtected: true` and store salt.
- Import: if `passwordProtected` is true, prompt for password, derive wrapping key, unwrap `keyMaterial`, then proceed with normal decryption.
- Backward compatible: v1.0.0 and v1.1.0 files load without password.

### 3.2 PDF Metadata Scrubbing

New file `src/core/redaction/metadata-scrub.ts`:

```typescript
export function scrubMetadata(pdfDoc: PDFDocument): void
```

Strips: Author, Creator, Producer, Title, Subject, Keywords, CreationDate, ModDate, XMP metadata stream. Called automatically during `createRedactionPackage` — no toggle needed.

Uses `pdf-lib`'s existing `setAuthor('')`, `setCreator('')`, etc. For XMP, remove the metadata stream from the PDF catalog if present.

### 3.3 Full Page Flattening

New file `src/core/redaction/page-flattener.ts`:

```typescript
export async function flattenAllPages(pdfBytes: Uint8Array, dpi: number): Promise<Uint8Array>
```

Renders each page to an off-screen canvas at specified DPI (default 200), replaces original page content with embedded image. Destroys all text layers, annotations, and hidden content.

- Exposed as a toggle in the UI: "Maximum security (flatten pages)"
- Default: off. Current pixel-level redaction is the default.
- Trade-off clearly communicated: larger file, no searchable text.

## 4. Risk Score & Audit Trail

### 4.1 Risk Score

New file `src/core/redaction/risk-score.ts`:

**Weights**:

| PII Type | Weight |
|----------|--------|
| AVS_NUMBER, IBAN, ID_NUMBER | 4 |
| PATIENT_ID, INSURANCE_NUMBER, CREDIT_CARD | 3 |
| PERSON, ADDRESS, DATE_OF_BIRTH | 2 |
| EMAIL, PHONE, IP_ADDRESS | 1 |

**Severity levels**: Clean (0), Low (1-5), Medium (6-15), High (16-30), Critical (30+).

Displayed as a badge in the review stage of the UI.

### 4.2 Audit Trail

New file `src/core/redaction/audit-trail.ts`:

Generates `document-audit.json` alongside redacted PDF and key file:

```typescript
interface AuditTrail {
  timestamp: string;
  documentHashPrefix: string;    // first 8 chars of SHA-256 — no filename
  pageCount: number;
  detectionsByType: Record<PiiType, number>;
  riskScore: number;
  severity: string;
  redactionMode: RedactionMode;
  passwordProtected: boolean;
  pagesFlattened: boolean;
  gocalmaVersion: string;
}
```

No PII values stored — safe for compliance sharing.

## 5. UI Changes

Minimal additions to the existing 4-stage workflow in `RedactionTool.tsx`:

- **Review stage**: Add risk score badge (colored by severity)
- **Export stage**: Add redaction mode dropdown (5 options), optional password field, flatten toggle
- **Download**: Bundle now includes 3 files: redacted PDF, key file, audit JSON

No structural UI changes — all additions fit within existing stages.

## 6. Files Changed/Created

### Modified
- `src/types/domain.ts` — RedactionMode, new PII types, audit types
- `src/core/pii/patterns.ts` — ~7 new regex patterns, Luhn validator
- `src/core/pii/detector.ts` — name propagation, dynamic confidence scoring
- `src/core/redaction/service.ts` — accept RedactionMode, generate audit trail, call metadata scrub
- `src/core/redaction/token-service.ts` — transformValue() per mode
- `src/core/redaction/pdf-redactor.ts` — mode-aware rectangle color/opacity
- `src/core/security/key-manager.ts` — PBKDF2 password wrapping, v1.2.0
- `src/ui/RedactionTool.tsx` — mode selector, risk badge, password field, flatten toggle

### New
- `src/core/redaction/synthesizer.ts` — fake data pools
- `src/core/redaction/metadata-scrub.ts` — PDF metadata stripping
- `src/core/redaction/page-flattener.ts` — full page rasterization
- `src/core/redaction/risk-score.ts` — weighted risk scoring
- `src/core/redaction/audit-trail.ts` — audit JSON generation

### Tests (New)
- `src/tests/credit-card.test.ts` — Luhn validation, pattern matching
- `src/tests/name-propagation.test.ts` — cross-page name detection
- `src/tests/risk-score.test.ts` — scoring logic
- `src/tests/metadata-scrub.test.ts` — metadata removal verification
- `src/tests/redaction-modes.test.ts` — mask/hash/highlight/synthesize transforms
- `src/tests/password-key-file.test.ts` — PBKDF2 encrypt/decrypt round-trip

## 7. Priority Order

If time gets tight, cut from the bottom:

1. **Detection improvements** (patterns + name propagation + confidence) — directly impacts recall
2. **Security** (password key files + metadata scrub + page flatten) — strongest differentiator
3. **Redaction modes** (mask, hash, highlight first; synthesize last) — feature breadth
4. **Risk score + audit trail** — polish

## 8. Out of Scope

- Batch/CLI mode
- PWA/offline support
- Interactive word-level clicking
- Watermarking
- LLM verification layer
- New NER models or backends
- Docker/deployment changes
