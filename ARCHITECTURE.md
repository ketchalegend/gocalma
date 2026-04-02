# Architecture

## System Overview

GoCalma is a local-first PDF PII redaction tool that runs entirely in the browser. No document content is sent to any server. The system uses a layered detection pipeline (regex, NER, OCR, context rules) with European-first patterns, pixel-level redaction, and encrypted reversible restoration.

```
                        +------------------+
                        |    React 19 UI   |
                        |  (src/ui/)       |
                        +--------+---------+
                                 |
         +-----------+-----------+-----------+-----------+
         |           |           |           |           |
    pdf/extractor  pii/detector  ocr/        redaction/  security/
         |           |           ocr-detector service     key-manager
         |     +-----+-----+        |           |
         |     |     |     |        |     +-----+-----+-----+
         |  patterns context  context   pdf-    token-  page-  unredact
         |           rules   scoring   redactor service flattener
         |                                       |
         |                                  synthesizer
         |
    (standalone)     detection/          profiles/
                     face-detector       presets
                     signature-detector
                     webgpu
```

## Module Dependency Graph

### Core Pipeline: Extract → Detect → Review → Redact → Export

**`src/core/pdf/extractor.ts`** — Extracts text, bounding boxes, and character spans from PDFs using `pdfjs-dist`. Produces `ExtractedPdf` with per-page layout data.

**`src/core/pii/detector.ts`** — Multi-strategy PII detection combining:
- Regex patterns with checksum validation (`patterns.ts`)
- Local NER via Transformers.js (`@xenova/transformers`)
- Context-based rules (`context-rules.ts`)
- Multi-pass detection with priority-based range locking
- Allow/deny lists with fuzzy matching

**`src/core/pii/patterns.ts`** — 30+ regex patterns across tiers:

| Tier | Examples |
|------|----------|
| Core Swiss | AHV/AVS, Swiss IBAN, insurance numbers |
| Core European | French NIR, Italian Codice Fiscale, Spanish DNI, Dutch BSN, UK NINO/NHS, German Steuer-IdNr, Belgian NN, Portuguese NIF, Austrian SVNr |
| Core Universal | Email, phone (7 country-specific + generic), IBAN (MOD-97), credit card (Luhn) |
| US & International | US SSN, US/UK passport |
| Technology Secrets | AWS keys, API keys (OpenAI, Stripe, GitHub, GitLab, Slack), PEM private keys |
| Context-Label | PII detected by surrounding keywords ("Name:", "Geburtsdatum:") |

Every checksum-validated pattern rejects matches that fail verification. No false positives on random digit sequences.

**`src/core/pii/context-rules.ts`** — Context-based detection using keyword proximity patterns.

**`src/core/pii/context-scoring.ts`** — Proximity-based confidence adjustment. Keywords near a detection boost or reduce confidence.

**`src/core/pii/fuzzy-match.ts`** — Levenshtein distance matching for OCR error tolerance on deny-list terms.

**`src/core/pii/safe-regex.ts`** — Safe regex execution with match limits (10,000) and input size caps (1MB) to prevent ReDoS.

### OCR Pipeline

**`src/core/ocr/ocr-detector.ts`** — Local OCR via `tesseract.js` with per-page routing. Auto-classifies each page as text-extractable or image-heavy. Text pages skip OCR. Image pages get full Tesseract treatment. OCR text is also fed to the NER pipeline for richer detection on image-only PDFs.

**`src/core/ocr/ocr-redaction.ts`** — Pixel-level redaction: renders pages to images, paints black over detected regions at exact coordinates, replaces the page content. This removes the underlying text layer so redacted content cannot be selected, searched, or detected by OS features.

### Redaction Pipeline

**`src/core/redaction/service.ts`** — Orchestrates the full redaction package: tokenization, visual redaction, OCR overlay redaction, optional page flattening, key file creation, metadata scrubbing, and audit trail generation.

**`src/core/redaction/pdf-redactor.ts`** — Draws visual redactions on PDF pages using `pdf-lib`.

**`src/core/redaction/token-service.ts`** — Five redaction modes:

| Mode | Behavior |
|------|----------|
| Redact | Black box replacement |
| Mask | Random character masking |
| Hash | #### character replacement |
| Highlight | Visual marker (yellow) |
| Synthesize | Fake replacement data (consistent per document) |

**`src/core/redaction/synthesizer.ts`** — Generates synthetic replacement data. Same original value always maps to the same synthetic replacement within a document, preventing correlation attacks.

**`src/core/redaction/page-flattener.ts`** — Optional full-page flattening for maximum security.

**`src/core/redaction/risk-score.ts`** — 0-100 privacy risk score with five severity levels.

**`src/core/redaction/audit-trail.ts`** — Timestamped audit metadata per redaction.

**`src/core/redaction/metadata-scrub.ts`** — Strips PDF metadata fields (author, title, timestamps).

### Visual Detection

**`src/core/detection/face-detector.ts`** — Canvas-based face/photo region detection using skin-tone pixel density analysis.

**`src/core/detection/signature-detector.ts`** — Heuristic signature detection via keyword proximity and ink density patterns.

**`src/core/detection/webgpu.ts`** — WebGPU acceleration detection with automatic WASM fallback for NER inference.

### Security & Restoration

**`src/core/security/key-manager.ts`** — AES-GCM encryption/decryption for `.gocalma` key files. Supports optional password protection via PBKDF2. Key file versions track format evolution (1.0.0 through 1.2.0).

**`src/core/redaction/unredact.ts`** — Restores original documents from a redacted PDF + `.gocalma` key file.

### Compliance Profiles

**`src/core/profiles/presets.ts`** — Five built-in presets: Swiss DPA, EU GDPR, Healthcare, Financial, and Full Scan. Each enables the PII types relevant to that compliance framework.

### Evaluation

**`scripts/evaluate-ground-truth.ts`** — Evaluates detection recall against ground-truth annotations in `ground-truth/`. Reports macro recall across all annotated PII types.

**`src/core/ground-truth/schema.ts`** + **`src/core/metrics/scoring.ts`** — Schema validation and scoring logic. Scoring computes macro recall only over types present in ground-truth annotations.

## Key Design Decisions

### Why Pixel-Level Redaction?

Drawing black rectangles over text in a PDF does not remove the underlying content. The text layer remains, so content stays selectable, searchable, and detectable by OS features (e.g., macOS data detectors showing phone numbers through "redacted" areas).

GoCalma renders each affected page to an image, paints black at detection coordinates, and replaces the page. The text layer is gone. Un-redaction still works because the original document is stored encrypted in the `.gocalma` key file.

### Why Multi-Strategy Detection?

No single approach handles all document types well:
- Regex catches structured patterns (IBANs, SSNs, phone numbers) with mathematical validation
- NER catches unstructured entities (names, organizations) that regex misses
- OCR handles scanned and image-heavy documents
- Context rules catch PII that only makes sense near specific keywords

The layered approach achieves 100% macro recall on the ground-truth benchmark.

### Why Per-Page OCR Routing?

A binary OCR flag wastes time on text-heavy PDFs and misses PII on mixed documents. Per-page classification routes each page to the right extraction path. Text pages skip OCR entirely. Image pages get Tesseract. Mixed pages get both with deduplication.

### Why Browser-Only?

The competition requires local-first processing with zero data transmission. Running in the browser means:
- Zero install (no Docker, no Python, no server)
- Zero data leaves the device
- Works on any OS with a modern browser
- NER via Transformers.js, OCR via tesseract.js, all client-side

## Types

All types are defined in `src/types/domain.ts`. Key types:
- `Detection` — A detected PII instance with type, text, bbox, source, confidence, and explanation
- `PiiType` — Union of all supported PII type strings (defined in `PII_TYPES` const array)
- `RedactionMode` — `redact | mask | hash | highlight | synthesize`
- `KeyFilePayload` — Encrypted key file format with version tracking
- `ExtractedPdf` — PDF extraction result with per-page text, bboxes, and character spans
