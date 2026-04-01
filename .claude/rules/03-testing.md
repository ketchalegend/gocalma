---
description: Testing conventions and commands
globs: ["src/tests/**/*", "**/*.test.ts"]
---

# Testing

## Commands

- `npm run test` — Run all Vitest unit tests
- `npm run test:fast` — Unit tests excluding slow integration/OCR tests
- `npm run test:watch` — Vitest in watch mode
- `npm run test:e2e` — Playwright end-to-end tests
- `npm run test:all` — Unit + e2e combined
- `npm run evaluate` — Ground-truth evaluator (reports macro recall)
- Single file: `npx vitest run src/tests/<file>.test.ts`

## Conventions

- Tests live in `src/tests/` (not colocated with source).
- Test environment: jsdom (configured in `vite.config.ts`).
- Setup file: `src/tests/setup.ts`.
- Ground-truth annotations in `ground-truth/` directory.
- Target: core text-PDF macro recall >= 97.50%.
- E2e tests validate full flows: upload -> detect -> review -> generate -> download.

## When to Run Tests

- After modifying detection logic (`src/core/pii/`): run `npm run test` and `npm run evaluate`.
- After modifying redaction logic: run `npm run test`.
- After UI changes: run `npm run test:e2e`.
- Before committing: run `npm run test:fast` at minimum.
