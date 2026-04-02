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
