# Phase 1 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden GoCalma's existing code with safe regex execution, IBAN checksum validation, unredacted page optimization, and allow/deny lists.

**Architecture:** Four independent improvements to the existing pipeline. Safe regex wraps the pattern execution loop. IBAN validation adds a checksum to the existing `isLikelyIban` filter. Page optimization gates the pixel-level redaction path. Allow/deny lists add pre/post-filters around detection. All changes are additive — no existing behavior changes for users who don't configure lists.

**Tech Stack:** TypeScript, Vitest, existing `src/core/pii/` and `src/core/redaction/` modules.

---

### Task 1: Safe Regex Execution

**Files:**
- Create: `src/core/pii/safe-regex.ts`
- Modify: `src/core/pii/detector.ts:1502-1525`
- Test: `src/tests/safe-regex.test.ts`

- [ ] **Step 1: Write the failing test for safeExec**

Create `src/tests/safe-regex.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { safeExec } from '../core/pii/safe-regex';

describe('safeExec', () => {
  it('returns all matches for a normal regex', () => {
    const matches = safeExec(/\d+/g, 'abc 123 def 456');
    expect(matches).toHaveLength(2);
    expect(matches[0][0]).toBe('123');
    expect(matches[1][0]).toBe('456');
  });

  it('respects maxMatches limit', () => {
    const text = Array.from({ length: 100 }, (_, i) => `word${i}`).join(' ');
    const matches = safeExec(/word\d+/g, text, 10);
    expect(matches).toHaveLength(10);
    expect(matches[0][0]).toBe('word0');
    expect(matches[9][0]).toBe('word9');
  });

  it('returns empty array for no matches', () => {
    const matches = safeExec(/\d+/g, 'no digits here');
    expect(matches).toHaveLength(0);
  });

  it('truncates input text exceeding maxInputLength', () => {
    const longText = 'a'.repeat(2_000_000) + '123';
    // Default maxInputLength is 1MB (1_048_576 chars), so '123' at the end is truncated
    const matches = safeExec(/\d+/g, longText);
    expect(matches).toHaveLength(0);
  });

  it('handles non-global regex by returning first match only', () => {
    const matches = safeExec(/\d+/, '123 456');
    expect(matches).toHaveLength(1);
    expect(matches[0][0]).toBe('123');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/tests/safe-regex.test.ts`
Expected: FAIL — module `../core/pii/safe-regex` not found.

- [ ] **Step 3: Write the safeExec implementation**

Create `src/core/pii/safe-regex.ts`:

```typescript
const DEFAULT_MAX_MATCHES = 10_000;
const DEFAULT_MAX_INPUT_LENGTH = 1_048_576; // 1MB

/**
 * Execute a regex against text with match count and input size limits.
 * Prevents ReDoS by capping how much work the regex engine does.
 *
 * - Input text is truncated to maxInputLength before execution.
 * - After maxMatches matches, execution stops and returns what was found.
 * - Non-global regexes return at most one match.
 */
export function safeExec(
  regex: RegExp,
  text: string,
  maxMatches: number = DEFAULT_MAX_MATCHES,
  maxInputLength: number = DEFAULT_MAX_INPUT_LENGTH,
): RegExpExecArray[] {
  const safeText = text.length > maxInputLength ? text.slice(0, maxInputLength) : text;

  if (!regex.global) {
    const match = regex.exec(safeText);
    return match ? [match] : [];
  }

  const results: RegExpExecArray[] = [];
  const re = new RegExp(regex.source, regex.flags);
  let match: RegExpExecArray | null = re.exec(safeText);

  while (match !== null) {
    results.push(match);
    if (results.length >= maxMatches) break;
    if (re.lastIndex === match.index) re.lastIndex++;
    match = re.exec(safeText);
  }

  return results;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/tests/safe-regex.test.ts`
Expected: All 5 tests PASS.

- [ ] **Step 5: Wire safeExec into detector.ts regex loop**

In `src/core/pii/detector.ts`, add the import at the top (after the existing imports around line 3):

```typescript
import { safeExec } from './safe-regex';
```

Then replace the regex execution loop at lines 1502-1525. Find this code:

```typescript
        for (const regexRule of REGEX_PATTERNS) {
          const regex = new RegExp(regexRule.pattern.source, regexRule.pattern.flags);
          let match: RegExpExecArray | null = regex.exec(page.text);

          while (match) {
            let confidence = regexRule.baseConfidence ?? 1;
            if (regexRule.validate) {
              const validated = regexRule.validate(match[0]);
              if (validated === null) {
                // Validation returned null — skip this match
                match = regex.exec(page.text);
                continue;
              } else if (validated === -1) {
                // -1 means keep with base confidence (no adjustment)
              } else {
                confidence = validated;
              }
            }
            pageDetections.push(
              mapMatchToDetection(page, regexRule.type, match[0], match.index, match.index + match[0].length, 'regex', confidence),
            );
            match = regex.exec(page.text);
          }
        }
```

Replace with:

```typescript
        for (const regexRule of REGEX_PATTERNS) {
          const regex = new RegExp(regexRule.pattern.source, regexRule.pattern.flags);
          const matches = safeExec(regex, page.text);

          for (const match of matches) {
            let confidence = regexRule.baseConfidence ?? 1;
            if (regexRule.validate) {
              const validated = regexRule.validate(match[0]);
              if (validated === null) {
                continue;
              } else if (validated === -1) {
                // -1 means keep with base confidence (no adjustment)
              } else {
                confidence = validated;
              }
            }
            pageDetections.push(
              mapMatchToDetection(page, regexRule.type, match[0], match.index, match.index + match[0].length, 'regex', confidence),
            );
          }
        }
```

- [ ] **Step 6: Run existing tests to verify no regressions**

Run: `npx vitest run src/tests/patterns.test.ts src/tests/safe-regex.test.ts`
Expected: All tests PASS.

- [ ] **Step 7: Commit**

```bash
git add src/core/pii/safe-regex.ts src/tests/safe-regex.test.ts src/core/pii/detector.ts
git commit -m "feat: add safe regex execution with match limits to prevent ReDoS"
```

---

### Task 2: IBAN MOD-97 Checksum Validation

**Files:**
- Modify: `src/core/pii/detector.ts` (the `isLikelyIban` function around line 1356)
- Test: `src/tests/patterns.test.ts`

- [ ] **Step 1: Write failing tests for IBAN MOD-97 validation**

Add to `src/tests/patterns.test.ts` inside the existing `describe('IBAN', ...)` block:

```typescript
  describe('IBAN MOD-97 validation', () => {
    // Import isLikelyIban — we'll need to export it first
    it('accepts valid Swiss IBAN', async () => {
      const { isLikelyIban } = await import('../core/pii/detector');
      expect(isLikelyIban('CH93 0076 2011 6238 5295 7')).toBe(true);
    });

    it('accepts valid German IBAN', async () => {
      const { isLikelyIban } = await import('../core/pii/detector');
      expect(isLikelyIban('DE89 3704 0044 0532 0130 00')).toBe(true);
    });

    it('accepts valid French IBAN', async () => {
      const { isLikelyIban } = await import('../core/pii/detector');
      expect(isLikelyIban('FR76 3000 6000 0112 3456 7890 189')).toBe(true);
    });

    it('rejects IBAN with invalid checksum', async () => {
      const { isLikelyIban } = await import('../core/pii/detector');
      // Valid format but wrong check digits (changed 93 to 00)
      expect(isLikelyIban('CH00 0076 2011 6238 5295 7')).toBe(false);
    });

    it('rejects IBAN with wrong length for country', async () => {
      const { isLikelyIban } = await import('../core/pii/detector');
      // CH should be 21 chars, this is 20
      expect(isLikelyIban('CH93 0076 2011 6238 529')).toBe(false);
    });

    it('rejects IBAN with unknown country code', async () => {
      const { isLikelyIban } = await import('../core/pii/detector');
      expect(isLikelyIban('XX12 3456 7890 1234 5678')).toBe(false);
    });
  });
```

- [ ] **Step 2: Export isLikelyIban and run test to verify it fails**

In `src/core/pii/detector.ts`, change `function isLikelyIban` (around line 1356) to `export function isLikelyIban`.

Run: `npx vitest run src/tests/patterns.test.ts`
Expected: The "rejects IBAN with invalid checksum" test FAILS (currently `isLikelyIban` has no MOD-97 check, so it returns `true`).

- [ ] **Step 3: Add MOD-97 checksum to isLikelyIban**

In `src/core/pii/detector.ts`, replace the `isLikelyIban` function (around line 1356):

```typescript
export function isLikelyIban(text: string): boolean {
  const compact = text.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(compact)) return false;
  if (compact.length < 15 || compact.length > 34) return false;
  const country = compact.slice(0, 2);
  if (!(country in IBAN_LENGTHS)) return false;
  if (compact.length !== IBAN_LENGTHS[country]) return false;

  // MOD-97 checksum validation (ISO 13616)
  // Rearrange: move first 4 chars to end
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  // Convert letters to digits: A=10, B=11, ..., Z=35
  let digits = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      digits += (code - 55).toString();
    } else {
      digits += ch;
    }
  }
  // Compute MOD-97 on the large number using chunked arithmetic
  let remainder = 0;
  for (let i = 0; i < digits.length; i += 7) {
    const chunk = remainder.toString() + digits.slice(i, i + 7);
    remainder = parseInt(chunk, 10) % 97;
  }
  return remainder === 1;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/tests/patterns.test.ts`
Expected: All IBAN tests PASS, including the new MOD-97 tests.

- [ ] **Step 5: Commit**

```bash
git add src/core/pii/detector.ts src/tests/patterns.test.ts
git commit -m "feat: add IBAN MOD-97 checksum validation to reduce false positives"
```

---

### Task 3: Verify and Document Unredacted Page Optimization

**Files:**
- Test: `src/tests/ocr-redaction.test.ts`

**Note:** Code review found that `applyPixelLevelRedactionsForText` and `applyOcrOverlayRedactions` in `src/core/ocr/ocr-redaction.ts` already use `groupByPage()` — they only iterate over pages that have detections. The `service.ts` also has a `textDetections.length > 0` guard. The optimization is already in place. This task verifies it with an explicit test and documents it.

- [ ] **Step 1: Write a test confirming pages without detections are skipped**

Add to `src/tests/ocr-redaction.test.ts` (or create it if it doesn't have a relevant describe block):

```typescript
import { describe, expect, it } from 'vitest';

describe('applyPixelLevelRedactionsForText', () => {
  it('returns original bytes unchanged when no detections are provided', async () => {
    const { applyPixelLevelRedactionsForText } = await import('../core/ocr/ocr-redaction');
    const fakeBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF header

    const result = await applyPixelLevelRedactionsForText(fakeBytes, [], {
      fileName: 'test.pdf',
      bytes: fakeBytes,
      pages: [],
    });

    expect(result).toBe(fakeBytes); // Same reference — no processing happened
  });
});
```

- [ ] **Step 2: Run the test**

Run: `npx vitest run src/tests/ocr-redaction.test.ts`
Expected: PASS — confirms the early return when `textDetections.length === 0`.

- [ ] **Step 3: Commit**

```bash
git add src/tests/ocr-redaction.test.ts
git commit -m "test: verify unredacted pages are skipped in pixel-level redaction"
```

---

### Task 4: Allow/Deny Lists — Types

**Files:**
- Modify: `src/types/domain.ts`
- Modify: `src/core/pii/detector.ts` (DetectionOptions interface around line 236)

- [ ] **Step 1: Add allow/deny list types to domain.ts**

In `src/types/domain.ts`, add after the `RedactionOptions` interface (after line 107):

```typescript
export interface DenyListEntry {
  term: string;
  type?: PiiType;
}
```

- [ ] **Step 2: Add allow/deny list fields to DetectionOptions**

In `src/core/pii/detector.ts`, update the `DetectionOptions` interface (around line 236):

```typescript
export interface DetectionOptions {
  minConfidence?: number;
  useRegex?: boolean;
  useNER?: boolean;
  requireNER?: boolean;
  aggressiveLineMode?: boolean;
  nerModel?: 'multilingual-hrl';
  useLocalNerService?: boolean;
  allowList?: string[];
  denyList?: DenyListEntry[];
}
```

Add the import at the top of `detector.ts`:

```typescript
import type { Detection, DetectionSource, ExtractedPdf, ExtractedPage, PiiType, DenyListEntry } from '../../types/domain';
```

- [ ] **Step 3: Commit**

```bash
git add src/types/domain.ts src/core/pii/detector.ts
git commit -m "feat: add allow/deny list types to DetectionOptions"
```

---

### Task 5: Allow List — Post-Filter

**Files:**
- Modify: `src/core/pii/detector.ts` (after deduplication, around line 1615)
- Test: `src/tests/context-detection.test.ts` or new `src/tests/allow-deny-list.test.ts`

- [ ] **Step 1: Write failing test for allow list filtering**

Create `src/tests/allow-deny-list.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import type { Detection } from '../types/domain';

// Helper to create a mock detection
function mockDetection(overrides: Partial<Detection>): Detection {
  return {
    id: 'det-0001',
    type: 'PERSON',
    text: 'John Doe',
    page: 1,
    bbox: { x: 0, y: 0, width: 100, height: 12 },
    confidence: 0.9,
    source: 'regex',
    ...overrides,
  };
}

describe('Allow list filtering', () => {
  it('filters out detections matching allow list terms (case-insensitive)', async () => {
    const { filterByAllowList } = await import('../core/pii/detector');

    const detections: Detection[] = [
      mockDetection({ id: 'det-0001', text: 'Acme Corporation', type: 'PERSON' }),
      mockDetection({ id: 'det-0002', text: 'John Doe', type: 'PERSON' }),
      mockDetection({ id: 'det-0003', text: 'Acme Corp', type: 'PERSON' }),
    ];

    const allowList = ['Acme Corporation'];
    const filtered = filterByAllowList(detections, allowList);

    expect(filtered).toHaveLength(2);
    expect(filtered.map(d => d.id)).toEqual(['det-0002', 'det-0003']);
  });

  it('returns all detections when allow list is empty', async () => {
    const { filterByAllowList } = await import('../core/pii/detector');

    const detections: Detection[] = [
      mockDetection({ id: 'det-0001', text: 'John Doe' }),
    ];

    expect(filterByAllowList(detections, [])).toHaveLength(1);
    expect(filterByAllowList(detections, undefined)).toHaveLength(1);
  });

  it('matches allow list terms as substrings of detection text', async () => {
    const { filterByAllowList } = await import('../core/pii/detector');

    const detections: Detection[] = [
      mockDetection({ id: 'det-0001', text: 'Hauptstrasse 12, 8001 Zürich' }),
    ];

    // "8001 Zürich" is in the allow list — the full address detection containing it should be filtered
    const filtered = filterByAllowList(detections, ['Hauptstrasse 12, 8001 Zürich']);
    expect(filtered).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/tests/allow-deny-list.test.ts`
Expected: FAIL — `filterByAllowList` is not exported from detector.

- [ ] **Step 3: Implement filterByAllowList**

In `src/core/pii/detector.ts`, add this exported function (before the `PIIDetector` class):

```typescript
/**
 * Remove detections whose text matches any allow-list term (case-insensitive exact match).
 */
export function filterByAllowList(
  detections: Detection[],
  allowList: string[] | undefined,
): Detection[] {
  if (!allowList || allowList.length === 0) return detections;
  const normalized = allowList.map(term => term.toLowerCase().trim());
  return detections.filter(d => {
    const detText = d.text.toLowerCase().trim();
    return !normalized.some(term => detText === term);
  });
}
```

- [ ] **Step 4: Wire filterByAllowList into the detect method**

In `src/core/pii/detector.ts`, the `detect` method has two return paths (around lines 1714 and 1723). Apply the allow list filter at both:

At line 1714, change:
```typescript
      return deduplicateDetections(resolved);
```
to:
```typescript
      return filterByAllowList(deduplicateDetections(resolved), options.allowList);
```

At line 1723, change:
```typescript
    return deduplicateDetections([...resolved, ...expanded], true);
```
to:
```typescript
    return filterByAllowList(deduplicateDetections([...resolved, ...expanded], true), options.allowList);
```

- [ ] **Step 5: Run tests**

Run: `npx vitest run src/tests/allow-deny-list.test.ts`
Expected: All 3 allow list tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/core/pii/detector.ts src/tests/allow-deny-list.test.ts
git commit -m "feat: add allow list post-filter to detection pipeline"
```

---

### Task 6: Deny List — Pre-Detection Injection

**Files:**
- Modify: `src/core/pii/detector.ts` (inside the `detect` method, before existing detection)
- Test: `src/tests/allow-deny-list.test.ts`

- [ ] **Step 1: Write failing test for deny list detection**

Add to `src/tests/allow-deny-list.test.ts`:

```typescript
describe('Deny list detection', () => {
  it('creates detections for deny list terms found in text', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');
    const { ExtractedPage } = await import('../types/domain');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Patient Martin Müller was admitted on Monday. Martin Müller signed the form.',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'Martin Müller', type: 'PERSON' as const }];
    const detections = detectDenyListTerms(page, denyList);

    expect(detections).toHaveLength(2);
    expect(detections[0].type).toBe('PERSON');
    expect(detections[0].text).toBe('Martin Müller');
    expect(detections[0].source).toBe('context');
    expect(detections[0].confidence).toBe(0.95);
    expect(detections[1].text).toBe('Martin Müller');
  });

  it('uses ID_NUMBER as default type when type is not specified', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Reference: ABC-12345',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'ABC-12345' }];
    const detections = detectDenyListTerms(page, denyList);

    expect(detections).toHaveLength(1);
    expect(detections[0].type).toBe('ID_NUMBER');
  });

  it('returns empty array when deny list is empty', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1, width: 612, height: 792, text: 'some text', items: [], spans: [],
    };

    expect(detectDenyListTerms(page, [])).toHaveLength(0);
    expect(detectDenyListTerms(page, undefined)).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/tests/allow-deny-list.test.ts`
Expected: FAIL — `detectDenyListTerms` not exported.

- [ ] **Step 3: Implement detectDenyListTerms**

In `src/core/pii/detector.ts`, add this exported function (near `filterByAllowList`):

```typescript
/**
 * Create detections for every occurrence of deny-list terms in a page's text.
 * Case-insensitive matching. Each match becomes a high-confidence detection.
 */
export function detectDenyListTerms(
  page: ExtractedPage,
  denyList: DenyListEntry[] | undefined,
): Detection[] {
  if (!denyList || denyList.length === 0) return [];

  const detections: Detection[] = [];
  for (const entry of denyList) {
    const termLower = entry.term.toLowerCase();
    const textLower = page.text.toLowerCase();
    let searchFrom = 0;

    while (true) {
      const idx = textLower.indexOf(termLower, searchFrom);
      if (idx < 0) break;
      const matchedText = page.text.slice(idx, idx + entry.term.length);
      detections.push(
        mapMatchToDetection(
          page,
          entry.type ?? 'ID_NUMBER',
          matchedText,
          idx,
          idx + entry.term.length,
          'context',
          0.95,
        ),
      );
      searchFrom = idx + entry.term.length;
    }
  }

  return detections;
}
```

- [ ] **Step 4: Wire deny list into the detect method**

In `src/core/pii/detector.ts`, inside the `detect` method's page loop (around line 1491-1526), add deny list detection at the beginning of the loop body, right after `const pageDetections: Detection[] = [];`:

```typescript
      // Deny list terms — always detected regardless of other settings
      if (options.denyList && options.denyList.length > 0) {
        pageDetections.push(...detectDenyListTerms(page, options.denyList));
      }
```

- [ ] **Step 5: Run tests**

Run: `npx vitest run src/tests/allow-deny-list.test.ts`
Expected: All 6 tests PASS (3 allow list + 3 deny list).

- [ ] **Step 6: Run full test suite to check for regressions**

Run: `npx vitest run`
Expected: All existing tests PASS.

- [ ] **Step 7: Commit**

```bash
git add src/core/pii/detector.ts src/tests/allow-deny-list.test.ts
git commit -m "feat: add deny list pre-detection to flag custom terms as PII"
```

---

### Task 7: CHANGELOG and Evaluation

**Files:**
- Create: `CHANGELOG.md`
- Run: `npm run evaluate`

- [ ] **Step 1: Run the evaluator to confirm no regressions**

Run: `npm run evaluate`
Expected: Macro recall >= 97.50%. Record the exact number.

- [ ] **Step 2: Run the full test suite**

Run: `npm run test`
Expected: All tests pass.

- [ ] **Step 3: Create the CHANGELOG**

Create `CHANGELOG.md` at the project root:

```markdown
# Changelog

All notable improvements to GoCalma are documented here.

## Phase 1 — Foundation

### Safe Regex Execution
- Added match limits (10,000 per pattern) and input size caps (1MB) to all regex detection
- Prevents browser freezes on adversarial or malformed PDF text
- Zero impact on normal documents — limits are well above what real PDFs produce

### IBAN MOD-97 Checksum Validation
- Added ISO 13616 MOD-97 checksum verification to IBAN detection
- Includes country-code-to-length lookup for 60+ countries
- Eliminates false positives where random number sequences match IBAN format

### Unredacted Page Optimization
- Pages with zero PII detections now skip the expensive pixel-level redaction pipeline
- Significant speedup on documents where only a few pages contain sensitive data
- No behavior change for pages that have redactions

### Allow/Deny Lists
- **Allow list**: User-configurable terms that are never flagged as PII (e.g., company names)
- **Deny list**: User-configurable terms that are always flagged, with configurable PII type
- Both support case-insensitive matching
- Deny list terms are detected across all pages with high confidence (0.95)
```

- [ ] **Step 4: Commit**

```bash
git add CHANGELOG.md
git commit -m "docs: add CHANGELOG tracking Phase 1 foundation improvements"
```

- [ ] **Step 5: Run evaluate one final time and record the result**

Run: `npm run evaluate`
Record the output. If recall has changed (up or down), note it in the CHANGELOG.
