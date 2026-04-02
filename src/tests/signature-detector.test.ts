import { describe, expect, it } from 'vitest';
import { findSignatureKeywords, isLikelySignatureRegion, locateSignatureKeywords, detectSignatureRegions } from '../core/detection/signature-detector';
import type { PageTextItem } from '../types/domain';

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

  describe('locateSignatureKeywords', () => {
    it('finds keyword positions from text items', () => {
      const items: PageTextItem[] = [
        { text: 'Unterschrift Kunde:', x: 50, y: 300, width: 120, height: 12 },
        { text: 'Some other text', x: 50, y: 500, width: 100, height: 12 },
      ];
      const locations = locateSignatureKeywords(items);
      expect(locations).toHaveLength(1);
      expect(locations[0].keyword).toBe('Unterschrift');
      expect(locations[0].x).toBe(50);
      expect(locations[0].y).toBe(300);
    });

    it('returns empty when no keywords in items', () => {
      const items: PageTextItem[] = [
        { text: 'Invoice total', x: 50, y: 300, width: 100, height: 12 },
      ];
      expect(locateSignatureKeywords(items)).toEqual([]);
    });

    it('deduplicates nearby keyword hits', () => {
      const items: PageTextItem[] = [
        { text: 'Unterschrift', x: 50, y: 300, width: 80, height: 12 },
        { text: 'Unterschrift:', x: 51, y: 301, width: 85, height: 12 },
      ];
      const locations = locateSignatureKeywords(items);
      expect(locations).toHaveLength(1);
    });
  });

  describe('isLikelySignatureRegion', () => {
    it('returns true for dark ink strokes on light background', () => {
      const data = new Uint8ClampedArray(50 * 20 * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255;
      }
      // Add ~14% dark ink pixels
      for (let i = 0; i < data.length; i += 4 * 7) {
        data[i] = 20; data[i + 1] = 20; data[i + 2] = 40; data[i + 3] = 255;
      }
      expect(isLikelySignatureRegion(data, 50, 20)).toBe(true);
    });

    it('returns true for sparse ink (2-5% range)', () => {
      const w = 100, h = 50;
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255;
      }
      // Add ~3% dark ink pixels
      for (let i = 0; i < data.length; i += 4 * 33) {
        data[i] = 20; data[i + 1] = 20; data[i + 2] = 40; data[i + 3] = 255;
      }
      expect(isLikelySignatureRegion(data, w, h)).toBe(true);
    });

    it('returns false for blank white region', () => {
      const data = new Uint8ClampedArray(50 * 20 * 4).fill(255);
      expect(isLikelySignatureRegion(data, 50, 20)).toBe(false);
    });

    it('returns false for fully dark region (text block)', () => {
      const data = new Uint8ClampedArray(50 * 20 * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 30; data[i + 1] = 30; data[i + 2] = 30; data[i + 3] = 255;
      }
      expect(isLikelySignatureRegion(data, 50, 20)).toBe(false);
    });
  });

  describe('detectSignatureRegions', () => {
    function makeImageData(canvasW: number, canvasH: number, inkRegions: { x: number; y: number; w: number; h: number }[] = []) {
      const data = new Uint8ClampedArray(canvasW * canvasH * 4);
      // White background
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255;
      }
      // Paint dark ink in specified regions
      for (const region of inkRegions) {
        for (let row = region.y; row < region.y + region.h && row < canvasH; row++) {
          for (let col = region.x; col < region.x + region.w && col < canvasW; col++) {
            // ~15% of pixels in the region are dark (sparse ink)
            if ((row * canvasW + col) % 7 === 0) {
              const idx = (row * canvasW + col) * 4;
              data[idx] = 20; data[idx + 1] = 20; data[idx + 2] = 30; data[idx + 3] = 255;
            }
          }
        }
      }
      return data;
    }

    it('detects signature to the right of keyword', () => {
      const pageW = 595, pageH = 842; // A4
      const canvasW = 1190, canvasH = 1684; // 2x scale
      const items: PageTextItem[] = [
        { text: 'Unterschrift Kunde:', x: 50, y: 300, width: 120, height: 12 },
      ];
      // Ink region to the right of the keyword (canvas coords: y=0 at top)
      // PDF y=300 means canvas y = (842-300-12)*2 = 1060
      // Right of keyword: canvas x = (50+120+5)*2 = 350
      const regions = detectSignatureRegions(
        items,
        makeImageData(canvasW, canvasH, [{ x: 350, y: 1020, w: 300, h: 100 }]),
        canvasW, canvasH, pageW, pageH,
      );
      expect(regions.length).toBeGreaterThanOrEqual(1);
      expect(regions[0].keyword).toBe('Unterschrift');
      // Bbox should be localized, not full page width
      expect(regions[0].width).toBeLessThan(pageW * 0.5);
    });

    it('detects signature below keyword', () => {
      const pageW = 595, pageH = 842;
      const canvasW = 1190, canvasH = 1684;
      const items: PageTextItem[] = [
        { text: 'Sign here:', x: 100, y: 400, width: 60, height: 12 },
      ];
      // Ink region below the keyword
      // PDF y=400, below means smaller y values (280-400 range)
      // Canvas y for PDF y=280: (842-280-120)*2 = 884
      const regions = detectSignatureRegions(
        items,
        makeImageData(canvasW, canvasH, [{ x: 140, y: 860, w: 300, h: 160 }]),
        canvasW, canvasH, pageW, pageH,
      );
      expect(regions.length).toBeGreaterThanOrEqual(1);
    });

    it('detects signature drawn over an inline placeholder', () => {
      const pageW = 595, pageH = 842;
      const canvasW = 1190, canvasH = 1684;
      const items: PageTextItem[] = [
        { text: 'Unterschrift Kunde: ____________________', x: 84, y: 582, width: 260, height: 13 },
      ];
      const regions = detectSignatureRegions(
        items,
        makeImageData(canvasW, canvasH, [{ x: 420, y: 490, w: 150, h: 50 }]),
        canvasW, canvasH, pageW, pageH,
      );

      expect(regions.length).toBeGreaterThanOrEqual(1);
      expect(regions[0].x).toBeGreaterThan(180);
      expect(regions[0].x + regions[0].width).toBeLessThan(360);
    });

    it('returns empty when no keywords found', () => {
      const items: PageTextItem[] = [
        { text: 'Invoice total', x: 50, y: 300, width: 100, height: 12 },
      ];
      const data = new Uint8ClampedArray(1190 * 1684 * 4).fill(255);
      const regions = detectSignatureRegions(items, data, 1190, 1684, 595, 842);
      expect(regions).toEqual([]);
    });

    it('returns empty when keyword found but no ink density', () => {
      const items: PageTextItem[] = [
        { text: 'Unterschrift:', x: 50, y: 300, width: 80, height: 12 },
      ];
      // All white, no ink
      const data = new Uint8ClampedArray(1190 * 1684 * 4).fill(255);
      const regions = detectSignatureRegions(items, data, 1190, 1684, 595, 842);
      expect(regions).toEqual([]);
    });
  });
});
