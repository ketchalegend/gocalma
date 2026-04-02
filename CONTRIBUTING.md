# Contributing to GoCalma

## Quick Start

```bash
git clone https://github.com/ketchalegend/gocalma.git
cd gocalma
npm install
npm run setup      # Downloads NER model + OCR language data (~5GB)
npm run dev        # Start dev server
```

Open the Vite URL in your browser and upload a PDF to verify everything works.

## Prerequisites

- Node.js 18+
- npm
- A modern desktop browser (Chrome or Firefox recommended)

## Project Structure

```
src/
  core/
    pdf/          # PDF text extraction (pdfjs-dist)
    pii/          # PII detection: patterns, detector, context rules, fuzzy matching
    ocr/          # OCR detection (tesseract.js) and pixel-level redaction
    redaction/    # Redaction orchestration, tokenization, synthesis, audit
    security/     # AES-GCM encryption for .gocalma key files
    detection/    # Face detector, signature detector, WebGPU acceleration
    profiles/     # Compliance presets (Swiss DPA, GDPR, Healthcare, etc.)
    metrics/      # Scoring logic for ground-truth evaluation
    ground-truth/ # Schema validation for ground-truth annotations
  types/
    domain.ts     # All type definitions (Detection, PiiType, RedactionMode, etc.)
  ui/             # React 19 frontend
  tests/          # All unit tests (38 files, 299+ tests)
ground-truth/     # Ground-truth annotations for benchmark evaluation
sample-pdfs/      # Test PDFs (synthetic data only)
scripts/          # Evaluation and setup scripts
```

## Commands

| Command | What it does |
|---------|-------------|
| `npm run dev` | Start Vite dev server |
| `npm run build` | TypeScript check + production build |
| `npm run lint` | ESLint |
| `npm run test` | Run all unit tests (Vitest) |
| `npm run test:fast` | Unit tests excluding slow integration/OCR tests |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:e2e` | Playwright end-to-end tests |
| `npm run test:all` | Unit + e2e combined |
| `npm run evaluate` | Ground-truth evaluator (reports macro recall) |

Run a single test file: `npx vitest run src/tests/<file>.test.ts`

## Development Workflow

### Before You Start

1. Create a feature branch from `main`
2. Read the relevant source files before making changes
3. Check `ARCHITECTURE.md` for module boundaries

### Making Changes

**Detection logic** (`src/core/pii/`):
1. Write or update tests in `src/tests/` first
2. Make your changes
3. Run `npm run test` to verify unit tests pass
4. Run `npm run evaluate` to check macro recall (must stay >= 97.50%, currently at 100%)
5. Never ship changes that reduce recall without explicit approval

**Redaction logic** (`src/core/redaction/`):
1. Run `npm run test` after changes
2. Verify both text-based and OCR redaction paths

**UI changes** (`src/ui/`):
1. Run `npm run test:e2e` after changes
2. Test the full flow: upload → detect → review → export

**Before committing**:
- Run `npm run test:fast` at minimum
- Run `npm run lint`

### Adding New PII Patterns

1. Add the regex to `src/core/pii/patterns.ts` with:
   - A per-type confidence score
   - A validator function if the format supports checksums (prevents false positives)
   - Context keywords if the pattern is broad (e.g., 9-digit numbers need "SSN" nearby)
2. Add the PII type to `PII_TYPES` in `src/types/domain.ts` if it's new
3. Add test cases in `src/tests/`
4. Run `npm run evaluate` to measure impact

### Testing

Tests live in `src/tests/` (not colocated with source). Test environment is jsdom, configured in `vite.config.ts` with setup file at `src/tests/setup.ts`.

Current test suite: 38 test files, 299+ unit tests, 2 Playwright e2e tests.

## Non-Negotiable Rules

1. **Zero data transmission** — Never introduce code that sends document content externally
2. **Local-only AI** — No remote model calls. NER runs via Transformers.js, OCR via tesseract.js
3. **User review before redaction** — Never auto-redact without user confirmation
4. **No real PII in the repo** — Use synthetic data only in tests and samples
5. **Don't weaken crypto** — Key files use AES-GCM. Don't downgrade.
6. **Pixel-level redaction** — Text layer must be fully removed on redacted pages

## Commit Messages

Use descriptive messages that explain the "why" not the "what":
- `fix: allow list matches OCR text without spaces`
- `feat: add per-page OCR routing with auto-classification`
- `docs: update competitive research with Phase 2 results`

Branch prefix `autoresearch/` is for experimental detection improvements.

## License

See [LICENSE](LICENSE).
