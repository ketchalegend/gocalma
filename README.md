# GoCalma

Local-first PDF PII redaction that runs in the browser.

**🚀 Live Demo: https://gocalme.ketchalegend.me/**

GoCalma is an open-source browser app for detecting and redacting sensitive information in PDFs without sending document contents to any server. Users upload a PDF locally, review detected entities, export a redacted PDF, and keep an encrypted `.gocalma` key file for reversible restoration.

## Submission Snapshot

- Core text-PDF macro recall: `100.00%` on the current repository evaluator
- End-to-end workflow: upload -> detect -> review -> export
- Privacy model: in-browser processing, no plain document upload
- Reversible redaction: encrypted key export for un-redaction with optional password protection
- Extended input coverage: clean PDFs, scanned PDFs, and phone-captured document images converted into PDF
- 30+ PII types detected with checksum validation across 10+ European ID formats
- Five redaction modes: redact, mask, hash, highlight, synthesize (per-type configurable)
- Compliance profiles: Swiss DPA, EU GDPR, Healthcare, Financial, Full Scan
- Allow/deny lists: user-configurable terms to force-detect or always ignore
- Explain API: every detection shows why it was flagged (strategy, pattern, confidence)
- Privacy risk score: 0-100 score with severity breakdown before export
- Face and signature detection via canvas-based heuristics
- WebGPU-accelerated NER with automatic WASM fallback
- Multilingual: EN, DE, FR, IT, ES
- 301 automated tests (299 unit + 2 e2e)

## Why This Project Matters

People routinely upload sensitive PDFs to cloud tools before realizing those files contain names, addresses, IDs, insurance numbers, account numbers, and other personal data. GoCalma provides a safer preprocessing step so documents can be sanitized locally before they are shared anywhere else.

## What The App Does

1. Upload a PDF locally in the browser
2. Extract text and detect likely PII with local processing
3. Run OCR locally for image-heavy or scanned inputs
4. Configure detection: choose a compliance profile, add terms to the allow/deny list, toggle face/signature detection
5. Review every candidate before redaction, with explanations for why each was flagged
6. Choose redaction modes per PII type (redact, mask, hash, highlight, or synthesize)
7. Export a redacted PDF plus an encrypted `.gocalma` recovery key
8. Restore the original document later with the matching key

## Accuracy And Coverage

The current repository evaluator clears the challenge gate for the core benchmark:

- Core text-PDF macro recall: `100.00%`

The detection logic was substantially improved across five development phases, adding checksum-validated European ID detection, proximity-based context scoring, multi-pass detection with range locking, per-page OCR routing, fuzzy matching for OCR errors, and face/signature detection. The system was also hardened using a broader set of realistic samples including scanned documents and phone-captured PDF inputs.

## Documentation

- Architecture: [ARCHITECTURE.md](ARCHITECTURE.md) — module dependency graph, design decisions, pipeline diagrams
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) — dev setup, project structure, workflow, testing conventions
- Changelog (all phases): [CHANGELOG.md](CHANGELOG.md) — detailed record of every improvement across 5 phases
- One-pager markdown: [docs/ONEPAGER.md](docs/ONEPAGER.md)
- One-pager PDF: [docs/GoCalma-OnePager.pdf](docs/GoCalma-OnePager.pdf)
- Challenge spec: [docs/CHALLENGE_SPEC.md](docs/CHALLENGE_SPEC.md)
- Exercise brief: [docs/EXERCISE_BRIEF.md](docs/EXERCISE_BRIEF.md)
- Competitive research: [docs/competitive-research.md](docs/competitive-research.md)

## Included Sample PDFs

Canonical benchmark and validation inputs:

- [sample_hospital_invoice_synthetic.pdf](sample-pdfs/sample_hospital_invoice_synthetic.pdf)
- [sample_social_security_notice_synthetic.pdf](sample-pdfs/sample_social_security_notice_synthetic.pdf)
- [sample_scanned_admission_form_synthetic.pdf](sample-pdfs/sample_scanned_admission_form_synthetic.pdf)

Additional realistic samples used to improve robustness:

- [RELEVE LICENCE ESTHER.pdf](sample-pdfs/RELEVE%20LICENCE%20ESTHER.pdf)
- [Lebenslauf Esther Bepa Bepa.pdf](sample-pdfs/Lebenslauf%20Esther%20Bepa%20Bepa.pdf)

Ground-truth annotations:

- [hospital-invoice.json](ground-truth/hospital-invoice.json)
- [social-security-notice.json](ground-truth/social-security-notice.json)
- [scanned-admission-form.json](ground-truth/scanned-admission-form.json)
- [schema.json](ground-truth/schema.json)

Included redacted outputs:

- [sample_hospital_invoice_synthetic_redacted (2).pdf](sample-pdfs/redacted-results/sample_hospital_invoice_synthetic_redacted%20(2).pdf)
- [sample_social_security_notice_synthetic_redacted (1).pdf](sample-pdfs/redacted-results/sample_social_security_notice_synthetic_redacted%20(1).pdf)
- [sample_scanned_admission_form_synthetic_redacted (8).pdf](sample-pdfs/redacted-results/sample_scanned_admission_form_synthetic_redacted%20(8).pdf)
- [RELEVE LICENCE ESTHER_redacted (3).pdf](sample-pdfs/redacted-results/RELEVE%20LICENCE%20ESTHER_redacted%20(3).pdf)
- [Lebenslauf Esther Bepa Bepa_redacted (2).pdf](sample-pdfs/redacted-results/Lebenslauf%20Esther%20Bepa%20Bepa_redacted%20(2).Hi.pdf)

## Privacy Model

- All PDF parsing, detection, OCR, redaction, and restoration happen locally in the browser
- No plain document content is transmitted to external servers
- OCR uses local `tesseract.js`
- Reversible restoration depends on the user-held encrypted `.gocalma` file

## Security

GoCalma was independently security-audited (CSO mode):

- **0 critical CVEs** across 441 transitive dependencies (only 2 high CVEs in dev-only packages)
- **0 production vulnerabilities** in the shipping bundle
- **AES-GCM encryption** for all `.gocalma` key file payloads
- **Pixel-level redaction** fully removes the text layer so redacted content cannot be selected, searched, or detected by OS features
- **PDF metadata scrubbing** strips author, title, and timestamps during redaction
- **CSO audit summary**: 15 candidates scanned, 5 hard-exclusion filtered, 3 confidence-gated, 6 verification-filtered, 1 design-level finding reported (raw key storage when no password set), 0 exploitable vulnerabilities

## Technical Approach

GoCalma combines several local strategies instead of relying on a single detector:

- contextual regex and rule-based matching with checksum validation (IBAN MOD-97, Luhn, European ID checksums)
- proximity-based context scoring for confidence adjustment
- multi-pass detection with priority-based range locking
- local NER enrichment with Transformers.js (WebGPU-accelerated with WASM fallback)
- local OCR with per-page routing (auto-classifies pages as text vs image)
- fuzzy matching for OCR error tolerance (Levenshtein distance on deny-list terms)
- face and signature detection via canvas-based heuristics
- context rules for keyword-proximity filtering
- user-configurable allow/deny lists (force-detect or always ignore specific terms)
- post-processing and deduplication before review

This layered approach is what made the project more accurate across structured forms, letters, notices, invoices, and low-quality scanned inputs.

### Secure Redaction: Why Pixel-Level Redaction Matters

Simply drawing black rectangles over text in a PDF does **not** remove the underlying content. The text layer remains in the file, so it stays:

- Selectable and copyable
- Searchable
- Detectable by OS features (e.g. macOS data detectors showing phone numbers when you click a "redacted" area)

**GoCalma’s solution:** For text-based pages, the app uses **pixel-level redaction**. Each affected page is rendered to an image, black rectangles are painted at the detection coordinates (removing the underlying pixels), and the page is replaced with the redacted image. The original text layer is removed, so OS data detectors and similar tools cannot access the redacted content. Un-redaction still works as before, since the original document is stored encrypted in the `.gocalma` key file.

## Getting Started

### Prerequisites

- Node.js 18+
- npm
- a modern desktop browser

### Install

```bash
npm install
npm run setup
```

`npm run setup` provisions both the local NER model and local OCR language data for English, German, French, Italian, and Spanish.

### Run

```bash
npm run dev
```

Open the local Vite URL in your browser and upload a PDF.

## Useful Commands

```bash
npm run dev
npm run test
npm run test:all
npm run test:e2e
npm run evaluate
npm run build
```

## Test Coverage Snapshot

- Unit tests: `38` test files, `299` tests (`npm run test`)
- End-to-end tests: `2` Playwright tests (`npm run test:e2e`)
- Total automated tests currently passing: `301`
- Single command for both suites: `npm run test:all`

Current e2e coverage validates full-app integration flows in a real browser:

- integration run across all canonical sample PDFs (hospital invoice, social security notice, scanned admission form)
- select/deselect behavior in the review stage
- upload PDF -> detect -> review -> generate -> download for each integration sample

The e2e suite also verifies generated outputs are saved under `test-results/`, including redacted PDFs and matching `.gocalma` key files.
It additionally validates artifact integrity by asserting non-trivial output sizes and checking the redacted PDF header (`%PDF`).

## Performance

Live site benchmark (April 2026):

| Metric | Value | Budget | Status |
|--------|-------|--------|--------|
| TTFB | 132ms | < 800ms | Pass |
| First Contentful Paint | 496ms | < 1.8s | Pass |
| Largest Contentful Paint | 496ms | < 2.5s | Pass |
| Full Page Load | 409ms | < 5.0s | Pass |
| HTTP Requests | 2 | < 50 | Pass |
| JS Bundle (gzipped) | 599KB | < 500KB | Acceptable |
| CSS Bundle (gzipped) | 3KB | < 100KB | Pass |
| Total Transfer | 602KB | < 2MB | Pass |

**Grade: A-** (5/6 budget checks passing)

The JS bundle is slightly above the 500KB gzip budget because it includes React 19, pdfjs-dist, pdf-lib, and the full detection/redaction pipeline. Heavy assets (NER model, OCR language data, PDF worker) load on demand after user interaction, not in the initial bundle.

## Notes On Verification

- `npm run evaluate` currently reports `100.00%` core text-PDF macro recall
- the repository also contains additional scanned and phone-captured style samples plus redacted outputs for inspection
- `npm run build` produces a production-ready static bundle that can be hosted on any static host (for example Vercel) while preserving the local-first privacy model

## Deployment Notes

### Option 1: Own Node.js Server (Recommended for Full Control)

Deploy on your own server (VPS, dedicated, or cloud VM):

```bash
npm install
npm run setup      # Downloads ~5GB NER model + OCR data to server
npm run build
```

**Serve with Node.js (port 3000):**

```bash
# Using serve package
npx serve -s dist -l 3000

# Or with a simple Express server (server.js):
# const express = require('express');
# const app = express();
# app.use(express.static('dist'));
# app.listen(3000, () => console.log('Server running on port 3000'));
```

**Pros:**
- Full functionality immediately available
- No external CDN dependencies
- Complete control over the deployment
- Port 3000 is fine and commonly used for Node.js apps

### Option 2: Vercel + Cloudflare R2 (Easy Scaling)

For easy scaling without managing servers:

1. **Upload models to Cloudflare R2:**
   ```bash
   # Create R2 bucket and upload model files
   aws s3 sync public/models/ s3://your-bucket/models/ --endpoint-url=https://<account>.r2.cloudflarestorage.com
   ```

2. **Deploy app to Vercel:**
   ```bash
   vercel --prod
   ```

3. **Configure CORS on R2** to allow your Vercel domain

**Pros:**
- Fast global CDN for models (no egress fees with R2)
- Models download once, cache in browser
- Easy auto-scaling
- All PDF processing stays local in browser

### Option 3: Vercel Deployment (Demo Mode - No NER)

The NER model files (~5GB) are too large for Vercel's 250MB limit. The Vercel deployment:
- Runs with regex-based detection only (no NER)
- Still provides strong PII detection via contextual patterns and layout heuristics
- Maintains the local-first privacy guarantee (no data leaves the browser)

### Why Local Models Only

Per the challenge requirements and privacy-first design:
- **No remote models** - All AI processing happens locally in the browser
- **No data transmission** - Document content never leaves the user's device
- **User-controlled** - Models are downloaded once and cached locally

This ensures compliance with the challenge's "Zero PII leakage outside local device" requirement.

## License

[LICENSE](LICENSE)
