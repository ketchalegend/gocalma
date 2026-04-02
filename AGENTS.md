# GoCalma Project Rules

## Mission
Win the GoCalma challenge with a local-first, open-source PDF PII redaction tool.
Reference spec: `docs/CHALLENGE_SPEC.md`.

## Product Scope (primary)
- Core + Reversible is mandatory for submission quality.
- OCR/Image redaction is stretch and must not break core delivery.

## Delivery Constraints
- No document content leaves the user environment.
- No server-side document processing.
- Reversible flow must preserve exact token mapping fidelity.

## Engineering Rules
- Prefer minimal, focused changes.
- Keep type safety strict; do not suppress type errors.
- Maintain deterministic outputs for token and key generation logic.
- Any new detection logic must include tests and evaluator impact checks.

## Bug Handling Rules
- Investigate the failing stage before editing code. Separate extraction, detection, dedupe/filtering, UI review state, and export/redaction.
- For OCR or layout bugs, confirm whether the problem is wrong text, wrong bbox, or wrong paint position. Those are different bugs and should not share the same fix by default.
- If a bug appears fixed in source but not in the browser, verify the running bundle or dev server is fresh before changing logic again.
- Add focused regression tests for the exact failure mode before or alongside the fix, especially for OCR heuristics and bbox handling.
- When changing coordinate math, verify all paths that consume `Detection.bbox`, not just the detector that produces it.
- Prefer short-lived debug logging that explains decisions at the point of rejection, dedupe, or painting. Remove or narrow logs once the bug is understood.
- Never "fix" OCR stretch bugs by weakening core text-PDF behavior. OCR changes must stay isolated from the core acceptance gates.

## Challenge Acceptance Gates
- Core text-PDF benchmark recall >= 90%.
- End-to-end flow: upload -> detect -> review -> download.
- Encrypted key export/import works for un-redaction.
- Deliverables present: public-repo-ready codebase, working demo flow, README architecture/usage.
- Local-first guarantee: no plain document payload transmitted externally.

## OCR Rules
- OCR uses per-page routing that auto-classifies pages as text vs image (replaced the binary `VITE_ENABLE_OCR` flag).
- OCR regressions must not reduce core gate outcomes.
- Report OCR metrics separately from core gate metrics.

## Product Judgement Rules
- Prioritize recall + transparent user review over silent precision misses.
- Never block core flow on OCR stretch work.
- Keep challenge narrative explicit in docs and demo scripts.
