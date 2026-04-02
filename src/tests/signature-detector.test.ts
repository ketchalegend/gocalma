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
});
