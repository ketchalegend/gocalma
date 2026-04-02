import type { PageTextItem } from '../../types/domain';

interface KeywordMatch {
  keyword: string;
  index: number;
  line: number;
}

interface KeywordLocation {
  keyword: string;
  text: string;
  /** PDF coordinate of the keyword text item (y=0 at bottom) */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SignatureRegion {
  /** PDF coordinates (y=0 at bottom) */
  x: number;
  y: number;
  width: number;
  height: number;
  keyword: string;
  confidence: number;
}

const SIGNATURE_KEYWORDS = [
  'Signature', 'Signed', 'Sign here', 'Authorized by',
  'Unterschrift', 'Unterzeichnet', 'Datum und Unterschrift',
  'Signature', 'Signé', 'Date et signature',
  'Firma', 'Firmato',
  'Firma', 'Firmado',
];

const PLACEHOLDER_PATTERN = /(?:[_\-–.=]{3,}|\.\s?\.\s?\.)/;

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
      let charCount = 0;
      let lineNum = 0;
      for (let i = 0; i < lines.length; i++) {
        if (charCount + lines[i].length >= idx) {
          lineNum = i;
          break;
        }
        charCount += lines[i].length + 1;
      }
      if (!matches.some(m => Math.abs(m.index - idx) < keyword.length)) {
        matches.push({ keyword, index: idx, line: lineNum });
      }
      searchFrom = idx + keyword.length;
    }
  }

  return matches;
}

/**
 * Locate signature keywords using the positioned text items from PDF extraction.
 * Returns the PDF-coordinate position of each keyword found.
 */
export function locateSignatureKeywords(items: PageTextItem[]): KeywordLocation[] {
  const locations: KeywordLocation[] = [];

  for (const item of items) {
    const textLower = item.text.toLowerCase();
    for (const keyword of SIGNATURE_KEYWORDS) {
      if (textLower.includes(keyword.toLowerCase())) {
        if (!locations.some(l => Math.abs(l.x - item.x) < 5 && Math.abs(l.y - item.y) < 5)) {
          locations.push({
            keyword,
            text: item.text,
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
          });
        }
      }
    }
  }

  return locations;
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
    if (r < 80 && g < 80 && b < 100) {
      darkPixels++;
    }
  }

  if (totalPixels === 0) return false;
  const coverage = darkPixels / totalPixels;
  return coverage >= 0.01 && coverage <= 0.35;
}

/**
 * Detect signature regions by searching localized areas near signature keywords.
 *
 * Instead of checking the entire bottom 40% of the page, this function:
 * 1. Finds keyword positions from extracted text items
 * 2. Scans two zones per keyword: right-of-keyword and below-keyword
 * 3. Checks ink density in each zone
 * 4. Returns tight bounding boxes in PDF coordinates
 */
export function detectSignatureRegions(
  items: PageTextItem[],
  imageData: Uint8ClampedArray,
  canvasWidth: number,
  canvasHeight: number,
  pageWidth: number,
  pageHeight: number,
): SignatureRegion[] {
  const keywords = locateSignatureKeywords(items);
  if (keywords.length === 0) return [];

  const regions: SignatureRegion[] = [];
  const xScale = canvasWidth / pageWidth;
  const yScale = canvasHeight / pageHeight;

  // Search zone dimensions in PDF points
  const ZONE_WIDTH = 250;
  const ZONE_HEIGHT_RIGHT = 80;  // zone to the right of keyword
  const ZONE_HEIGHT_BELOW = 120; // zone below keyword

  for (const kw of keywords) {
    const inlineZone = buildInlinePlaceholderZone(kw);

    // Zone 1: to the right of the keyword (common: "Unterschrift: [sig]")
    const rightZone = {
      pdfX: kw.x + kw.width + 5,
      pdfY: kw.y - 20,
      pdfW: ZONE_WIDTH,
      pdfH: ZONE_HEIGHT_RIGHT,
    };

    // Zone 2: below the keyword (common: "Signature\n____\n[sig]")
    const belowZone = {
      pdfX: Math.max(0, kw.x - 30),
      pdfY: kw.y - ZONE_HEIGHT_BELOW,
      pdfW: ZONE_WIDTH + 60,
      pdfH: ZONE_HEIGHT_BELOW,
    };

    const zones = inlineZone ? [inlineZone, rightZone, belowZone] : [rightZone, belowZone];

    for (const zone of zones) {
      // Clamp to page bounds
      const pdfX = Math.max(0, Math.min(zone.pdfX, pageWidth));
      const pdfY = Math.max(0, Math.min(zone.pdfY, pageHeight));
      const pdfW = Math.min(zone.pdfW, pageWidth - pdfX);
      const pdfH = Math.min(zone.pdfH, pageHeight - pdfY);
      if (pdfW < 10 || pdfH < 10) continue;

      // Convert PDF coords (y=0 at bottom) to canvas coords (y=0 at top)
      const cx = Math.floor(pdfX * xScale);
      const cy = Math.floor((pageHeight - pdfY - pdfH) * yScale);
      const cw = Math.floor(pdfW * xScale);
      const ch = Math.floor(pdfH * yScale);

      // Clamp to canvas bounds
      const cx0 = Math.max(0, Math.min(cx, canvasWidth - 1));
      const cy0 = Math.max(0, Math.min(cy, canvasHeight - 1));
      const cw0 = Math.min(cw, canvasWidth - cx0);
      const ch0 = Math.min(ch, canvasHeight - cy0);
      if (cw0 < 10 || ch0 < 5) continue;

      // Extract the zone pixels from the full-page imageData
      const zoneData = extractSubImage(imageData, canvasWidth, cx0, cy0, cw0, ch0);
      if (isLikelySignatureRegion(zoneData, cw0, ch0)) {
        // Check we don't already have a region overlapping this one
        const overlaps = regions.some(r =>
          r.x < pdfX + pdfW && r.x + r.width > pdfX &&
          r.y < pdfY + pdfH && r.y + r.height > pdfY
        );
        if (!overlaps) {
          regions.push({
            x: pdfX,
            y: pdfY,
            width: pdfW,
            height: pdfH,
            keyword: kw.keyword,
            confidence: 0.8,
          });
        }
      }
    }
  }

  return regions;
}

function buildInlinePlaceholderZone(kw: KeywordLocation): { pdfX: number; pdfY: number; pdfW: number; pdfH: number } | null {
  const match = PLACEHOLDER_PATTERN.exec(kw.text);
  if (!match || typeof match.index !== 'number') return null;

  const textLength = kw.text.length;
  if (textLength <= 0) return null;

  const placeholderStart = match.index;
  const placeholderEnd = placeholderStart + match[0].length;
  const startRatio = placeholderStart / textLength;
  const endRatio = Math.min(1, placeholderEnd / textLength);
  const pdfX = kw.x + kw.width * startRatio;
  const pdfW = Math.max(36, kw.width * (endRatio - startRatio));

  return {
    pdfX,
    pdfY: kw.y - Math.max(18, kw.height * 1.5),
    pdfW,
    pdfH: Math.max(40, kw.height * 3.5),
  };
}

/**
 * Extract a rectangular sub-region from full-page RGBA image data.
 */
function extractSubImage(
  imageData: Uint8ClampedArray,
  fullWidth: number,
  x: number,
  y: number,
  w: number,
  h: number,
): Uint8ClampedArray {
  const sub = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    const srcOffset = ((y + row) * fullWidth + x) * 4;
    const dstOffset = row * w * 4;
    sub.set(imageData.subarray(srcOffset, srcOffset + w * 4), dstOffset);
  }
  return sub;
}
