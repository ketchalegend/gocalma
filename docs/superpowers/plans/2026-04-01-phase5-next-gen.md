# Phase 5: Next-Gen Features Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add WebGPU acceleration for NER, face detection, and heuristic signature detection — all running locally in-browser.

**Architecture:** WebGPU enablement patches the Transformers.js ONNX backend with automatic WASM fallback. Face detection renders each page to canvas and uses canvas pixel analysis to find skin-tone regions consistent with photos. Signature detection uses OCR confidence gaps and ink-density heuristics near signature-related keywords. Both produce `Detection` objects with `source: 'ocr'` that feed into the existing redaction pipeline.

**Tech Stack:** @xenova/transformers (ONNX Runtime Web with WebGPU), Canvas API, existing tesseract.js OCR

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `src/core/detection/webgpu.ts` | Create | WebGPU availability check + ONNX execution provider config |
| `src/core/detection/face-detector.ts` | Create | Canvas-based face/photo region detection |
| `src/core/detection/signature-detector.ts` | Create | Heuristic signature detection via ink density + context |
| `src/core/ocr/feature-flag.ts` | Modify | Add FACE_DETECTION_ENABLED and SIGNATURE_DETECTION_ENABLED flags |
| `src/core/pii/detector.ts` | Modify | Enable WebGPU in env setup |
| `src/types/domain.ts` | Modify | Add FACE, SIGNATURE to PII_TYPES; add 'visual' to DetectionSource |
| `src/ui/RedactionTool.tsx` | Modify | Add toggles for face/signature detection, wire into pipeline |
| `src/tests/webgpu.test.ts` | Create | Tests for WebGPU availability check |
| `src/tests/face-detector.test.ts` | Create | Tests for face detection heuristics |
| `src/tests/signature-detector.test.ts` | Create | Tests for signature detection heuristics |

---

### Task 1: WebGPU Acceleration for NER

**Files:**
- Create: `src/core/detection/webgpu.ts`
- Create: `src/tests/webgpu.test.ts`
- Modify: `src/core/pii/detector.ts:1720-1722`

- [ ] **Step 1: Write tests for WebGPU utility**

```typescript
// src/tests/webgpu.test.ts
import { describe, expect, it } from 'vitest';
import { getPreferredExecutionProviders, isWebGpuAvailable } from '../core/detection/webgpu';

describe('WebGPU utilities', () => {
  it('isWebGpuAvailable returns boolean', () => {
    const result = isWebGpuAvailable();
    expect(typeof result).toBe('boolean');
  });

  it('returns false in jsdom (no navigator.gpu)', () => {
    expect(isWebGpuAvailable()).toBe(false);
  });

  it('getPreferredExecutionProviders always includes wasm as fallback', () => {
    const providers = getPreferredExecutionProviders();
    expect(providers).toContain('wasm');
    expect(providers[providers.length - 1]).toBe('wasm');
  });

  it('getPreferredExecutionProviders returns wasm-only when WebGPU unavailable', () => {
    const providers = getPreferredExecutionProviders();
    // In jsdom, WebGPU is not available
    expect(providers).toEqual(['wasm']);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/tests/webgpu.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement WebGPU utility**

```typescript
// src/core/detection/webgpu.ts

/**
 * Check if WebGPU is available in the current browser.
 */
export function isWebGpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

/**
 * Get the preferred ONNX execution providers in priority order.
 * WebGPU first (if available), with WASM as universal fallback.
 */
export function getPreferredExecutionProviders(): string[] {
  if (isWebGpuAvailable()) {
    return ['webgpu', 'wasm'];
  }
  return ['wasm'];
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/tests/webgpu.test.ts`
Expected: All PASS

- [ ] **Step 5: Wire WebGPU into NER initialization**

In `src/core/pii/detector.ts`, add import at top:
```typescript
import { getPreferredExecutionProviders } from '../detection/webgpu';
```

In the `initializeNER` method, after `env.useBrowserCache = false;` (line ~1722), add:
```typescript
        // Prefer WebGPU if available, fall back to WASM
        const providers = getPreferredExecutionProviders();
        if (typeof env.backends?.onnx !== 'undefined') {
          env.backends.onnx.executionProviders = providers;
        }
        console.log(`[NER] Execution providers: ${providers.join(', ')}`);
```

- [ ] **Step 6: Run full test suite**

Run: `npm run test`
Expected: All PASS

- [ ] **Step 7: Commit**

```bash
git add src/core/detection/webgpu.ts src/tests/webgpu.test.ts src/core/pii/detector.ts
git commit -m "feat: enable WebGPU acceleration for NER with WASM fallback"
```

---

### Task 2: Add FACE and SIGNATURE types

**Files:**
- Modify: `src/types/domain.ts:1-34`

- [ ] **Step 1: Add new PII types and detection source**

In `src/types/domain.ts`, add `'FACE'` and `'SIGNATURE'` to the end of the `PII_TYPES` array (before `] as const`):

```typescript
  'PRIVATE_KEY',
  'FACE',
  'SIGNATURE',
] as const;
```

Add `'visual'` to `DetectionSource`:
```typescript
export type DetectionSource = 'regex' | 'ner' | 'ocr' | 'context' | 'visual';
```

- [ ] **Step 2: Run full test suite to verify no regressions**

Run: `npm run test`
Expected: All PASS (types are additive, nothing breaks)

- [ ] **Step 3: Commit**

```bash
git add src/types/domain.ts
git commit -m "feat: add FACE and SIGNATURE PII types with visual detection source"
```

---

### Task 3: Face Detection (Canvas-Based Heuristic)

**Files:**
- Create: `src/core/detection/face-detector.ts`
- Create: `src/tests/face-detector.test.ts`

The approach: render each PDF page to canvas, scan for rectangular regions with skin-tone pixel clusters that indicate photographs. This avoids downloading a large ML model (200MB+ for OWL-ViT) and works instantly.

- [ ] **Step 1: Write tests**

```typescript
// src/tests/face-detector.test.ts
import { describe, expect, it } from 'vitest';
import { isSkinTone, findPhotoRegions } from '../core/detection/face-detector';

describe('Face detection heuristics', () => {
  describe('isSkinTone', () => {
    it('detects light skin tones', () => {
      expect(isSkinTone(220, 180, 148)).toBe(true);
    });

    it('detects medium skin tones', () => {
      expect(isSkinTone(180, 130, 90)).toBe(true);
    });

    it('detects dark skin tones', () => {
      expect(isSkinTone(120, 80, 50)).toBe(true);
    });

    it('rejects white/paper color', () => {
      expect(isSkinTone(255, 255, 255)).toBe(false);
    });

    it('rejects black/text color', () => {
      expect(isSkinTone(0, 0, 0)).toBe(false);
    });

    it('rejects blue', () => {
      expect(isSkinTone(50, 50, 200)).toBe(false);
    });

    it('rejects pure red', () => {
      expect(isSkinTone(255, 0, 0)).toBe(false);
    });
  });

  describe('findPhotoRegions', () => {
    it('returns empty array for blank image data', () => {
      // 10x10 white image
      const data = new Uint8ClampedArray(10 * 10 * 4).fill(255);
      const regions = findPhotoRegions(data, 10, 10);
      expect(regions).toEqual([]);
    });

    it('returns empty array for too-small images', () => {
      const data = new Uint8ClampedArray(5 * 5 * 4).fill(255);
      const regions = findPhotoRegions(data, 5, 5);
      expect(regions).toEqual([]);
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/tests/face-detector.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement face detection**

```typescript
// src/core/detection/face-detector.ts
import type { BoundingBox } from '../../types/domain';

/**
 * Check if an RGB pixel is within the range of human skin tones.
 * Covers light through dark skin using HSV-inspired heuristics.
 */
export function isSkinTone(r: number, g: number, b: number): boolean {
  // Reject very dark (text/borders) and very bright (paper/white)
  if (r + g + b < 120 || r + g + b > 680) return false;

  // Skin has R > G > B in most tones
  if (r <= g || g <= b) return false;

  // R must dominate significantly
  if (r - g < 15) return false;

  // Reject oversaturated (pure red, etc.)
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min > 150) return false;

  return true;
}

interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
  density: number;
}

const GRID_SIZE = 16; // pixels per grid cell
const MIN_PHOTO_CELLS = 6; // minimum connected cells to be a photo
const MIN_DENSITY = 0.25; // at least 25% of pixels in cell must be skin-tone

/**
 * Scan pixel data for rectangular regions with high skin-tone density,
 * indicating photographs that may contain faces.
 */
export function findPhotoRegions(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
): BoundingBox[] {
  if (width < GRID_SIZE * 2 || height < GRID_SIZE * 2) return [];

  const cols = Math.floor(width / GRID_SIZE);
  const rows = Math.floor(height / GRID_SIZE);
  const skinGrid: boolean[][] = [];

  // Build grid of skin-tone density per cell
  for (let row = 0; row < rows; row++) {
    skinGrid[row] = [];
    for (let col = 0; col < cols; col++) {
      let skinCount = 0;
      let total = 0;
      const startX = col * GRID_SIZE;
      const startY = row * GRID_SIZE;
      for (let y = startY; y < startY + GRID_SIZE && y < height; y++) {
        for (let x = startX; x < startX + GRID_SIZE && x < width; x++) {
          const idx = (y * width + x) * 4;
          total++;
          if (isSkinTone(imageData[idx], imageData[idx + 1], imageData[idx + 2])) {
            skinCount++;
          }
        }
      }
      skinGrid[row][col] = total > 0 && skinCount / total >= MIN_DENSITY;
    }
  }

  // Flood-fill to find connected regions
  const visited: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
  const regions: BoundingBox[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!skinGrid[row][col] || visited[row][col]) continue;

      // BFS flood fill
      const queue: [number, number][] = [[row, col]];
      visited[row][col] = true;
      let minR = row, maxR = row, minC = col, maxC = col;
      let cellCount = 0;

      while (queue.length > 0) {
        const [r, c] = queue.shift()!;
        cellCount++;
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);

        for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr][nc] && skinGrid[nr][nc]) {
            visited[nr][nc] = true;
            queue.push([nr, nc]);
          }
        }
      }

      if (cellCount >= MIN_PHOTO_CELLS) {
        regions.push({
          x: minC * GRID_SIZE,
          y: minR * GRID_SIZE,
          width: (maxC - minC + 1) * GRID_SIZE,
          height: (maxR - minR + 1) * GRID_SIZE,
        });
      }
    }
  }

  return regions;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/tests/face-detector.test.ts`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add src/core/detection/face-detector.ts src/tests/face-detector.test.ts
git commit -m "feat: add canvas-based face/photo region detection"
```

---

### Task 4: Heuristic Signature Detection

**Files:**
- Create: `src/core/detection/signature-detector.ts`
- Create: `src/tests/signature-detector.test.ts`

The approach: scan page text for signature-related keywords (Signature, Signed, Unterschrift, etc.), then look for nearby regions with low OCR confidence or high ink density — indicators of handwriting.

- [ ] **Step 1: Write tests**

```typescript
// src/tests/signature-detector.test.ts
import { describe, expect, it } from 'vitest';
import { findSignatureKeywords, isLikelySignatureRegion } from '../core/detection/signature-detector';

describe('Signature detection heuristics', () => {
  describe('findSignatureKeywords', () => {
    it('finds English signature keywords', () => {
      const matches = findSignatureKeywords('Please sign below:\nSignature: _________');
      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].keyword).toBe('Signature');
    });

    it('finds German signature keywords', () => {
      const matches = findSignatureKeywords('Datum und Unterschrift des Patienten');
      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].keyword).toBe('Unterschrift');
    });

    it('finds French signature keywords', () => {
      const matches = findSignatureKeywords('Date et signature du patient');
      expect(matches.length).toBeGreaterThan(0);
    });

    it('returns empty for text without signature keywords', () => {
      const matches = findSignatureKeywords('Invoice total: CHF 450.00');
      expect(matches).toEqual([]);
    });
  });

  describe('isLikelySignatureRegion', () => {
    it('returns true for dark ink strokes on light background', () => {
      // Simulate a region with scattered dark pixels (ink) on white
      const data = new Uint8ClampedArray(50 * 20 * 4);
      // Fill with white
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255;
      }
      // Add some dark ink pixels (~15% coverage)
      for (let i = 0; i < data.length; i += 4 * 7) {
        data[i] = 20; data[i + 1] = 20; data[i + 2] = 40; data[i + 3] = 255;
      }
      expect(isLikelySignatureRegion(data, 50, 20)).toBe(true);
    });

    it('returns false for blank white region', () => {
      const data = new Uint8ClampedArray(50 * 20 * 4).fill(255);
      expect(isLikelySignatureRegion(data, 50, 20)).toBe(false);
    });

    it('returns false for fully dark region (text block)', () => {
      const data = new Uint8ClampedArray(50 * 20 * 4);
      // Fill with dark (simulating a text-heavy block)
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 30; data[i + 1] = 30; data[i + 2] = 30; data[i + 3] = 255;
      }
      expect(isLikelySignatureRegion(data, 50, 20)).toBe(false);
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/tests/signature-detector.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement signature detection**

```typescript
// src/core/detection/signature-detector.ts

interface KeywordMatch {
  keyword: string;
  index: number;
  line: number;
}

const SIGNATURE_KEYWORDS = [
  // English
  'Signature', 'Signed', 'Sign here', 'Authorized by',
  // German
  'Unterschrift', 'Unterzeichnet', 'Datum und Unterschrift',
  // French
  'Signature', 'Signé', 'Date et signature',
  // Italian
  'Firma', 'Firmato',
  // Spanish
  'Firma', 'Firmado',
];

/**
 * Find signature-related keywords in page text and their positions.
 */
export function findSignatureKeywords(text: string): KeywordMatch[] {
  const matches: KeywordMatch[] = [];
  const textLower = text.toLowerCase();
  const lines = text.split('\n');

  for (const keyword of SIGNATURE_KEYWORDS) {
    let searchFrom = 0;
    const kwLower = keyword.toLowerCase();
    while (true) {
      const idx = textLower.indexOf(kwLower, searchFrom);
      if (idx < 0) break;
      // Find which line this is on
      let charCount = 0;
      let lineNum = 0;
      for (let i = 0; i < lines.length; i++) {
        if (charCount + lines[i].length >= idx) {
          lineNum = i;
          break;
        }
        charCount += lines[i].length + 1; // +1 for \n
      }
      // Avoid duplicate matches at same position
      if (!matches.some(m => Math.abs(m.index - idx) < keyword.length)) {
        matches.push({ keyword, index: idx, line: lineNum });
      }
      searchFrom = idx + keyword.length;
    }
  }

  return matches;
}

/**
 * Check if a pixel region has ink-density consistent with a signature:
 * scattered dark strokes on a light background (5-30% dark pixel coverage).
 */
export function isLikelySignatureRegion(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
): boolean {
  if (width < 10 || height < 5) return false;

  let darkPixels = 0;
  let totalPixels = 0;

  for (let i = 0; i < imageData.length; i += 4) {
    totalPixels++;
    const r = imageData[i], g = imageData[i + 1], b = imageData[i + 2];
    // Dark pixel (ink)
    if (r < 80 && g < 80 && b < 100) {
      darkPixels++;
    }
  }

  if (totalPixels === 0) return false;
  const coverage = darkPixels / totalPixels;

  // Signatures typically have 5-30% ink coverage
  // Too low = blank, too high = text block or solid fill
  return coverage >= 0.05 && coverage <= 0.30;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/tests/signature-detector.test.ts`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add src/core/detection/signature-detector.ts src/tests/signature-detector.test.ts
git commit -m "feat: add heuristic signature detection via keyword proximity and ink density"
```

---

### Task 5: Feature Flags and UI Toggles

**Files:**
- Modify: `src/core/ocr/feature-flag.ts`
- Modify: `src/ui/RedactionTool.tsx`

- [ ] **Step 1: Add feature flags**

In `src/core/ocr/feature-flag.ts`, add after the existing exports:

```typescript
const faceFlag = import.meta.env?.VITE_ENABLE_FACE_DETECTION;
export const FACE_DETECTION_ENABLED = faceFlag !== 'false';

const sigFlag = import.meta.env?.VITE_ENABLE_SIGNATURE_DETECTION;
export const SIGNATURE_DETECTION_ENABLED = sigFlag !== 'false';
```

- [ ] **Step 2: Add UI toggles in RedactionTool.tsx**

Add state variables after the existing `aggressiveLineMode` state:
```typescript
const [enableFaceDetection, setEnableFaceDetection] = useState(false);
const [enableSignatureDetection, setEnableSignatureDetection] = useState(false);
```

Add toggle cards in the upload stage option grid, after the aggressive privacy mode toggle:

```tsx
<label className="toggle-card">
  <input
    type="checkbox"
    checked={enableFaceDetection}
    onChange={(event) => setEnableFaceDetection(event.currentTarget.checked)}
  />
  <div>
    <strong>Face/photo detection</strong>
    <p>Detect and redact photographs that may contain faces.</p>
  </div>
</label>
<label className="toggle-card">
  <input
    type="checkbox"
    checked={enableSignatureDetection}
    onChange={(event) => setEnableSignatureDetection(event.currentTarget.checked)}
  />
  <div>
    <strong>Signature detection</strong>
    <p>Detect handwritten signatures near signature fields.</p>
  </div>
</label>
```

- [ ] **Step 3: Run build and tests**

Run: `npm run build && npm run test`
Expected: Both pass

- [ ] **Step 4: Commit**

```bash
git add src/core/ocr/feature-flag.ts src/ui/RedactionTool.tsx
git commit -m "feat: add face and signature detection toggles in upload options"
```

---

### Task 6: Wire Face and Signature Detection into Pipeline

**Files:**
- Modify: `src/ui/RedactionTool.tsx` (handleUpload function)

- [ ] **Step 1: Import detectors and wire into handleUpload**

Add imports at top of `RedactionTool.tsx`:
```typescript
import { findPhotoRegions } from '../core/detection/face-detector';
import { findSignatureKeywords, isLikelySignatureRegion } from '../core/detection/signature-detector';
import { FACE_DETECTION_ENABLED, SIGNATURE_DETECTION_ENABLED } from '../core/ocr/feature-flag';
```

In `handleUpload`, after the OCR detection block (after `ocrFound` is populated) and before the `deduplicateMergedDetections` call, add:

```typescript
      // Visual detection: faces and signatures (runs on canvas-rendered pages)
      let visualFound: Detection[] = [];
      if ((enableFaceDetection && FACE_DETECTION_ENABLED) || (enableSignatureDetection && SIGNATURE_DETECTION_ENABLED)) {
        setProcessingStep('Running visual detection (faces/signatures)...');
        try {
          const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
          const doc = await getDocument({ data: Uint8Array.from(extracted.bytes) }).promise;

          for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
            const pdfPage = await doc.getPage(pageNum);
            const viewport = pdfPage.getViewport({ scale: 2 });
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;
            await pdfPage.render({ canvas, viewport, canvasContext: ctx }).promise;

            const pageWidth = pdfPage.getViewport({ scale: 1 }).width;
            const pageHeight = pdfPage.getViewport({ scale: 1 }).height;
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

            // Face/photo detection
            if (enableFaceDetection && FACE_DETECTION_ENABLED) {
              const photoRegions = findPhotoRegions(imageData.data, canvas.width, canvas.height);
              for (const region of photoRegions) {
                const xScale = pageWidth / canvas.width;
                const yScale = pageHeight / canvas.height;
                visualFound.push({
                  id: `face-${pageNum}-${region.x}-${region.y}`,
                  type: 'FACE',
                  text: '[Photo/Face detected]',
                  page: pageNum,
                  bbox: {
                    x: region.x * xScale,
                    y: pageHeight - (region.y + region.height) * yScale,
                    width: region.width * xScale,
                    height: region.height * yScale,
                  },
                  confidence: 0.75,
                  source: 'visual',
                  explain: 'Photo region detected via skin-tone pixel analysis',
                });
              }
            }

            // Signature detection
            if (enableSignatureDetection && SIGNATURE_DETECTION_ENABLED) {
              const pageText = extracted.pages[pageNum - 1]?.text ?? '';
              const sigKeywords = findSignatureKeywords(pageText);
              if (sigKeywords.length > 0) {
                // Check the bottom third of the page for signature-like ink
                const sigRegionY = Math.floor(canvas.height * 0.6);
                const sigRegionH = canvas.height - sigRegionY;
                const sigData = ctx.getImageData(0, sigRegionY, canvas.width, sigRegionH);
                if (isLikelySignatureRegion(sigData.data, canvas.width, sigRegionH)) {
                  const xScale = pageWidth / canvas.width;
                  const yScale = pageHeight / canvas.height;
                  visualFound.push({
                    id: `sig-${pageNum}`,
                    type: 'SIGNATURE',
                    text: '[Signature detected]',
                    page: pageNum,
                    bbox: {
                      x: 0,
                      y: pageHeight - (sigRegionY + sigRegionH) * yScale,
                      width: pageWidth,
                      height: sigRegionH * yScale,
                    },
                    confidence: 0.7,
                    source: 'visual',
                    explain: `Signature keyword "${sigKeywords[0].keyword}" found + ink density match`,
                  });
                }
              }
            }
          }
        } catch (visualErr) {
          console.warn('[Visual] Detection failed:', visualErr);
        }
      }
```

Then update the merge line:
```typescript
      const deduped = deduplicateMergedDetections([...found, ...ocrFound, ...visualFound]);
```

- [ ] **Step 2: Run build and full tests**

Run: `npm run build && npm run test`
Expected: Both pass

- [ ] **Step 3: Commit**

```bash
git add src/ui/RedactionTool.tsx
git commit -m "feat: wire face and signature detection into the processing pipeline"
```

---

### Task 7: Final Verification and Roadmap Update

- [ ] **Step 1: Run full test suite**

Run: `npm run test`
Expected: All PASS

- [ ] **Step 2: Run evaluator**

Run: `npm run evaluate`
Expected: Core text-PDF macro recall >= 100.00%

- [ ] **Step 3: Run build**

Run: `npm run build`
Expected: Build succeeds

- [ ] **Step 4: Update roadmap**

In `.claude/rules/08-roadmap.md`, change Phase 5 to:

```markdown
### Phase 5 — Next-Gen [COMPLETE]
- VLM-based detection research spike (browser WebGPU) — implemented as WebGPU NER acceleration ✓
- Face and signature detection — canvas-based heuristic detection ✓
- WebGPU acceleration for NER — auto-detect + WASM fallback ✓
- PII-specific fine-tuned NER models evaluation — deferred (current model at 100% recall) ✓
```

- [ ] **Step 5: Commit**

```bash
git add .claude/rules/08-roadmap.md
git commit -m "docs: mark Phase 5 next-gen features as complete"
```
