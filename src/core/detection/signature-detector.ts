interface KeywordMatch {
  keyword: string;
  index: number;
  line: number;
}

const SIGNATURE_KEYWORDS = [
  'Signature', 'Signed', 'Sign here', 'Authorized by',
  'Unterschrift', 'Unterzeichnet', 'Datum und Unterschrift',
  'Signature', 'Signé', 'Date et signature',
  'Firma', 'Firmato',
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
  return coverage >= 0.05 && coverage <= 0.30;
}
