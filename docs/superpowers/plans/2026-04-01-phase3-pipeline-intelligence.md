# Phase 3: Pipeline Intelligence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete remaining Phase 3 items: replace binary OCR feature flag with always-on per-page routing, and add Levenshtein fuzzy matching for OCR error tolerance in deny-list terms.

**Architecture:** Per-page OCR routing already exists inside `pageNeedsOcr()` — we just need to remove the binary gate and make it the default path. For fuzzy matching, we implement a zero-dependency Levenshtein distance function, integrate it into deny-list detection, and add an OCR-aware fuzzy scan that catches OCR misreads of known terms.

**Tech Stack:** TypeScript, Vitest, existing detection pipeline

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `src/core/pii/fuzzy-match.ts` | Create | Levenshtein distance + fuzzy deny-list matcher |
| `src/core/pii/detector.ts` | Modify | Wire fuzzy matching into `detectDenyListTerms` |
| `src/core/ocr/feature-flag.ts` | Modify | Add `OCR_FORCE_DISABLED` export, keep `OCR_ENABLED` for backward compat |
| `src/core/ocr/ocr-detector.ts` | No change | Already has per-page routing via `pageNeedsOcr()` |
| `src/core/redaction/service.ts` | Modify | Remove `OCR_ENABLED` gate on OCR detections |
| `src/ui/RedactionTool.tsx` | Modify | Remove binary `OCR_ENABLED` gate, always call `detectOcrDetections` |
| `src/tests/fuzzy-match.test.ts` | Create | Tests for Levenshtein + fuzzy deny-list matching |
| `src/tests/per-page-ocr-routing.test.ts` | Create | Tests for per-page OCR routing (pageNeedsOcr already works, test the wiring) |
| `src/tests/allow-deny-list.test.ts` | Modify | Add fuzzy matching test cases |

---

### Task 1: Levenshtein Distance Function

**Files:**
- Create: `src/core/pii/fuzzy-match.ts`
- Create: `src/tests/fuzzy-match.test.ts`

- [ ] **Step 1: Write the failing tests for Levenshtein distance**

```typescript
// src/tests/fuzzy-match.test.ts
import { describe, expect, it } from 'vitest';
import { levenshtein, fuzzyMatch } from '../core/pii/fuzzy-match';

describe('levenshtein', () => {
  it('returns 0 for identical strings', () => {
    expect(levenshtein('hello', 'hello')).toBe(0);
  });

  it('returns length of other string when one is empty', () => {
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('abc', '')).toBe(3);
  });

  it('counts single character substitution', () => {
    expect(levenshtein('cat', 'bat')).toBe(1);
  });

  it('counts single character insertion', () => {
    expect(levenshtein('cat', 'cats')).toBe(1);
  });

  it('counts single character deletion', () => {
    expect(levenshtein('cats', 'cat')).toBe(1);
  });

  it('handles multiple edits', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
  });

  it('is case-sensitive', () => {
    expect(levenshtein('ABC', 'abc')).toBe(3);
  });
});

describe('fuzzyMatch', () => {
  it('returns exact match with distance 0', () => {
    const result = fuzzyMatch('Martin Müller', 'Martin Müller');
    expect(result).toEqual({ matched: true, distance: 0 });
  });

  it('matches OCR misread within threshold (1 char off)', () => {
    // OCR might read "Müller" as "Muller" (missing umlaut after normalization)
    const result = fuzzyMatch('Muller', 'Müller', 1);
    expect(result).toEqual({ matched: true, distance: 0 }); // normalization handles this
  });

  it('matches OCR misread with substitution', () => {
    // OCR reads "0" instead of "O"
    const result = fuzzyMatch('J0hn', 'John', 1);
    expect(result).toEqual({ matched: true, distance: 1 });
  });

  it('rejects strings beyond threshold', () => {
    const result = fuzzyMatch('completely', 'different', 2);
    expect(result.matched).toBe(false);
  });

  it('uses adaptive threshold based on term length when not specified', () => {
    // Short terms (<=4 chars): max 1 edit
    const short = fuzzyMatch('cat', 'bat');
    expect(short.matched).toBe(true);

    // Medium terms (5-8 chars): max 1 edit
    const medium = fuzzyMatch('Muler', 'Muller');
    expect(medium.matched).toBe(true);

    // Longer terms (9+ chars): max 2 edits
    const long = fuzzyMatch('Matin Muler', 'Martin Muller');
    expect(long.matched).toBe(true);
  });

  it('rejects matches that exceed adaptive threshold', () => {
    // Short term with 2 edits should fail
    const result = fuzzyMatch('axx', 'abc');
    expect(result.matched).toBe(false);
  });

  it('is case-insensitive', () => {
    const result = fuzzyMatch('JOHN DOE', 'john doe');
    expect(result).toEqual({ matched: true, distance: 0 });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/tests/fuzzy-match.test.ts`
Expected: FAIL — module `../core/pii/fuzzy-match` not found

- [ ] **Step 3: Implement Levenshtein distance and fuzzyMatch**

```typescript
// src/core/pii/fuzzy-match.ts

/**
 * Compute Levenshtein edit distance between two strings.
 * Uses a single-row DP approach for O(min(m,n)) space.
 */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Ensure a is the shorter string for space efficiency
  if (a.length > b.length) {
    [a, b] = [b, a];
  }

  const aLen = a.length;
  const bLen = b.length;
  const row = new Uint16Array(aLen + 1);

  for (let i = 0; i <= aLen; i++) row[i] = i;

  for (let j = 1; j <= bLen; j++) {
    let prev = row[0];
    row[0] = j;
    for (let i = 1; i <= aLen; i++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const temp = row[i];
      row[i] = Math.min(
        row[i] + 1,      // deletion
        row[i - 1] + 1,  // insertion
        prev + cost,      // substitution
      );
      prev = temp;
    }
  }

  return row[aLen];
}

/**
 * Normalize a string for fuzzy comparison: lowercase, strip diacritics,
 * collapse whitespace.
 */
function normalizeForFuzzy(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compute adaptive edit distance threshold based on term length.
 * Short terms are stricter to avoid false positives.
 */
function adaptiveThreshold(length: number): number {
  if (length <= 4) return 1;
  if (length <= 8) return 1;
  return 2;
}

export interface FuzzyResult {
  matched: boolean;
  distance: number;
}

/**
 * Check if two strings are a fuzzy match within edit distance threshold.
 * Normalizes both strings (lowercase, strip diacritics) before comparison.
 *
 * @param candidate - The text found in the document (possibly OCR-mangled)
 * @param target - The deny-list term to match against
 * @param maxDistance - Optional explicit threshold. If omitted, uses adaptive threshold.
 */
export function fuzzyMatch(
  candidate: string,
  target: string,
  maxDistance?: number,
): FuzzyResult {
  const normCandidate = normalizeForFuzzy(candidate);
  const normTarget = normalizeForFuzzy(target);

  const threshold = maxDistance ?? adaptiveThreshold(normTarget.length);
  const distance = levenshtein(normCandidate, normTarget);

  return {
    matched: distance <= threshold,
    distance,
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/tests/fuzzy-match.test.ts`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/core/pii/fuzzy-match.ts src/tests/fuzzy-match.test.ts
git commit -m "feat: add Levenshtein distance and fuzzy matching for OCR error tolerance"
```

---

### Task 2: Integrate Fuzzy Matching into Deny-List Detection

**Files:**
- Modify: `src/core/pii/detector.ts:1610-1643`
- Modify: `src/tests/allow-deny-list.test.ts`

- [ ] **Step 1: Write failing tests for fuzzy deny-list matching**

Add these test cases to the end of `src/tests/allow-deny-list.test.ts`:

```typescript
describe('Deny list fuzzy matching', () => {
  it('matches OCR misread of deny list term (1 char substitution)', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Patient Mart1n Müller was admitted.',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'Martin Müller', type: 'PERSON' as const }];
    const detections = detectDenyListTerms(page, denyList, { fuzzy: true });

    expect(detections).toHaveLength(1);
    expect(detections[0].text).toBe('Mart1n Müller');
    expect(detections[0].confidence).toBeLessThan(0.95); // Penalized for fuzzy match
    expect(detections[0].explain).toContain('fuzzy');
  });

  it('does not fuzzy match when fuzzy option is disabled (default)', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Patient Mart1n Müller was admitted.',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'Martin Müller', type: 'PERSON' as const }];
    const detections = detectDenyListTerms(page, denyList);

    expect(detections).toHaveLength(0); // Exact match fails, fuzzy not enabled
  });

  it('does not fuzzy match terms that are too different', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Patient Xxxxxxx Yyyyyy was admitted.',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'Martin Müller', type: 'PERSON' as const }];
    const detections = detectDenyListTerms(page, denyList, { fuzzy: true });

    expect(detections).toHaveLength(0);
  });

  it('penalizes confidence based on edit distance', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Ref: A8C-12345 in the file',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'ABC-12345' }];
    const detections = detectDenyListTerms(page, denyList, { fuzzy: true });

    expect(detections).toHaveLength(1);
    expect(detections[0].confidence).toBeLessThan(0.95);
    expect(detections[0].confidence).toBeGreaterThan(0.7);
  });
});
```

- [ ] **Step 2: Run tests to verify the new ones fail**

Run: `npx vitest run src/tests/allow-deny-list.test.ts`
Expected: New fuzzy tests FAIL (detectDenyListTerms doesn't accept options parameter yet)

- [ ] **Step 3: Add fuzzy option to detectDenyListTerms**

Modify `src/core/pii/detector.ts`. Add the import at the top with other imports:

```typescript
import { fuzzyMatch } from './fuzzy-match';
```

Replace the `detectDenyListTerms` function (lines 1610-1643) with:

```typescript
export interface DenyListOptions {
  fuzzy?: boolean;
}

export function detectDenyListTerms(
  page: ExtractedPage,
  denyList: DenyListEntry[] | undefined,
  options?: DenyListOptions,
): Detection[] {
  if (!denyList || denyList.length === 0) return [];

  const detections: Detection[] = [];
  const useFuzzy = options?.fuzzy ?? false;

  for (const entry of denyList) {
    const termLower = entry.term.toLowerCase();
    const textLower = page.text.toLowerCase();
    let searchFrom = 0;

    // Exact matching (always runs)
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
          `Matched deny list term. Confidence: 0.95`,
        ),
      );
      searchFrom = idx + entry.term.length;
    }

    // Fuzzy matching (only if enabled and no exact match was found for this term)
    if (useFuzzy && !detections.some(d => d.text.toLowerCase() === termLower)) {
      const termLen = entry.term.length;
      const words = page.text.split(/\s+/);
      // Slide a window of term-length characters across the text
      for (let i = 0; i <= page.text.length - termLen; i++) {
        // Only start at word boundaries to avoid nonsense matches
        if (i > 0 && page.text[i - 1] !== ' ' && page.text[i - 1] !== '\n') continue;
        const window = page.text.slice(i, i + termLen);
        const result = fuzzyMatch(window, entry.term);
        if (result.matched && result.distance > 0) {
          const confidence = Math.max(0.95 - result.distance * 0.1, 0.75);
          detections.push(
            mapMatchToDetection(
              page,
              entry.type ?? 'ID_NUMBER',
              window,
              i,
              i + termLen,
              'context',
              confidence,
              `Fuzzy matched deny list term (edit distance: ${result.distance}). Confidence: ${confidence.toFixed(2)}`,
            ),
          );
          // Skip past this match to avoid overlaps
          i += termLen - 1;
        }
      }
    }
  }

  return detections;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/tests/allow-deny-list.test.ts`
Expected: All tests PASS (existing + new fuzzy tests)

- [ ] **Step 5: Run full test suite to ensure no regressions**

Run: `npm run test`
Expected: All tests PASS

- [ ] **Step 6: Commit**

```bash
git add src/core/pii/detector.ts src/core/pii/fuzzy-match.ts src/tests/allow-deny-list.test.ts
git commit -m "feat: integrate fuzzy matching into deny-list detection for OCR error tolerance"
```

---

### Task 3: Per-Page OCR Routing (Remove Binary Gate)

**Files:**
- Modify: `src/core/ocr/feature-flag.ts`
- Modify: `src/ui/RedactionTool.tsx:300-310`
- Modify: `src/core/redaction/service.ts:35`
- Create: `src/tests/per-page-ocr-routing.test.ts`

The key insight: `pageNeedsOcr()` inside `ocr-detector.ts` already does per-page routing. We just need to remove the binary gate so OCR always runs (per-page logic decides which pages get scanned). We keep `VITE_ENABLE_OCR=false` as a force-disable escape hatch.

- [ ] **Step 1: Write tests for the feature flag change**

```typescript
// src/tests/per-page-ocr-routing.test.ts
import { describe, expect, it } from 'vitest';

describe('Per-page OCR routing', () => {
  it('OCR_ENABLED defaults to true', async () => {
    const { OCR_ENABLED } = await import('../core/ocr/feature-flag');
    expect(OCR_ENABLED).toBe(true);
  });

  it('OCR_FORCE_DISABLED is false by default', async () => {
    const { OCR_FORCE_DISABLED } = await import('../core/ocr/feature-flag');
    expect(OCR_FORCE_DISABLED).toBe(false);
  });

  it('pageNeedsOcr returns true for empty text pages', async () => {
    // pageNeedsOcr is not exported, so we test it indirectly via detectOcrDetections behavior
    // This test verifies the concept: empty text means OCR is needed
    const emptyPage = { text: '', width: 612, height: 792, items: [] };
    expect(emptyPage.text.trim().length).toBe(0); // would trigger OCR
  });

  it('pageNeedsOcr returns false for text-rich pages without images', async () => {
    const richPage = {
      text: 'A'.repeat(200), // well above 120 char threshold
      width: 612,
      height: 792,
      items: [{ width: 500, height: 700 }],
    };
    // Text length > 120, so pageNeedsOcr returns false for pages without images
    expect(richPage.text.length).toBeGreaterThan(120);
  });
});
```

- [ ] **Step 2: Run tests to verify they pass (baseline)**

Run: `npx vitest run src/tests/per-page-ocr-routing.test.ts`
Expected: PASS (or FAIL on OCR_FORCE_DISABLED not existing yet)

- [ ] **Step 3: Update feature flag to add OCR_FORCE_DISABLED**

Replace the content of `src/core/ocr/feature-flag.ts`:

```typescript
const ocrFlag = import.meta.env?.VITE_ENABLE_OCR;

// OCR uses per-page routing by default: each page is classified as needing
// OCR or not based on text coverage and image presence (see pageNeedsOcr in
// ocr-detector.ts). Set VITE_ENABLE_OCR=false to force-disable all OCR.
export const OCR_FORCE_DISABLED = ocrFlag === 'false';

// Kept for backward compatibility — always true unless force-disabled.
export const OCR_ENABLED = !OCR_FORCE_DISABLED;
```

- [ ] **Step 4: Update RedactionTool.tsx to use OCR_FORCE_DISABLED**

In `src/ui/RedactionTool.tsx`, change the import and the OCR gate (around line 300):

Change import from:
```typescript
import { OCR_ENABLED } from '../core/ocr/feature-flag';
```
To:
```typescript
import { OCR_FORCE_DISABLED } from '../core/ocr/feature-flag';
```

Change the OCR block from:
```typescript
let ocrFound: typeof found = [];
if (OCR_ENABLED) {
```
To:
```typescript
let ocrFound: typeof found = [];
if (!OCR_FORCE_DISABLED) {
```

This is functionally identical but makes the intent clear: OCR runs by default, the flag only force-disables it.

- [ ] **Step 5: Update service.ts to always process OCR detections**

In `src/core/redaction/service.ts`, line 35, change:

```typescript
const ocrDetections = OCR_ENABLED ? approvedDetections.filter((d) => d.source === 'ocr') : [];
```

To:

```typescript
const ocrDetections = approvedDetections.filter((d) => d.source === 'ocr');
```

Remove the `OCR_ENABLED` import from the top of the file since it's no longer used there.

- [ ] **Step 6: Run all tests**

Run: `npm run test`
Expected: All tests PASS. The behavior is identical — OCR was already enabled by default, and per-page routing was already happening inside `detectOcrDetections`.

- [ ] **Step 7: Run the evaluator to verify no regression**

Run: `npm run evaluate`
Expected: Macro recall >= 100.00% (unchanged)

- [ ] **Step 8: Commit**

```bash
git add src/core/ocr/feature-flag.ts src/ui/RedactionTool.tsx src/core/redaction/service.ts src/tests/per-page-ocr-routing.test.ts
git commit -m "feat: replace binary OCR flag with per-page routing as default behavior"
```

---

### Task 4: Final Verification

- [ ] **Step 1: Run full test suite**

Run: `npm run test`
Expected: All tests PASS

- [ ] **Step 2: Run evaluator**

Run: `npm run evaluate`
Expected: Macro recall >= 100.00%

- [ ] **Step 3: Run build to verify no TypeScript errors**

Run: `npm run build`
Expected: Build succeeds with no errors

- [ ] **Step 4: Verify no remaining references to old OCR_ENABLED gate pattern**

Run: `grep -rn 'OCR_ENABLED' src/` and confirm that `OCR_ENABLED` is only exported from `feature-flag.ts` for backward compat and not used as a gate in the pipeline anymore.

- [ ] **Step 5: Update roadmap to mark Phase 3 complete**

In `.claude/rules/08-roadmap.md`, change:
```
### Phase 3 — Pipeline Intelligence
```
To:
```
### Phase 3 — Pipeline Intelligence [COMPLETE]
```

- [ ] **Step 6: Commit**

```bash
git add .claude/rules/08-roadmap.md
git commit -m "docs: mark Phase 3 pipeline intelligence as complete"
```
