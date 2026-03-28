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
