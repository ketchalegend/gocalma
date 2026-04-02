---
description: Technology stack and dependency guidelines
globs: ["package.json", "vite.config.*", "tsconfig.*"]
---

# Tech Stack

- **Runtime**: Browser (no Node.js server required for core functionality)
- **Language**: TypeScript (strict)
- **Framework**: React 19
- **Bundler**: Vite
- **PDF**: `pdfjs-dist` (extraction), `pdf-lib` (redaction/modification)
- **NER**: `@xenova/transformers` (Transformers.js, in-browser)
- **OCR**: `tesseract.js` (local)
- **Testing**: Vitest (unit), Playwright (e2e)
- **Linting**: ESLint

## Dependency Rules

- No cloud AI SDKs or remote model dependencies.
- Prefer libraries that work in the browser without Node.js polyfills.
- Large dependencies (models, language data) are downloaded at setup time, not bundled.
