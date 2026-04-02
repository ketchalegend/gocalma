import { describe, expect, it } from 'vitest';
import { computePrivacyScore } from '../core/redaction/risk-score';
import type { Detection } from '../types/domain';

function mockDetection(type: Detection['type'], confidence = 0.9): Detection {
  return {
    id: `det-${Math.random().toString(36).slice(2)}`,
    type,
    text: 'test',
    page: 1,
    bbox: { x: 0, y: 0, width: 100, height: 12 },
    confidence,
    source: 'regex',
  };
}

describe('computePrivacyScore', () => {
  it('returns score 0 and level clean for empty detections', () => {
    const result = computePrivacyScore([]);
    expect(result.score).toBe(0);
    expect(result.level).toBe('clean');
    expect(result.breakdown.byConfidence).toEqual({ high: 0, medium: 0, low: 0 });
  });

  it('returns low score for a single email detection', () => {
    const result = computePrivacyScore([mockDetection('EMAIL')]);
    // rawSum = 1, score = 10 * log2(2) = 10
    expect(result.score).toBe(10);
    expect(result.level).toBe('low');
  });

  it('returns medium score for mixed detections', () => {
    const result = computePrivacyScore([
      mockDetection('PERSON'),
      mockDetection('PERSON'),
      mockDetection('IBAN'),
      mockDetection('PHONE'),
    ]);
    // rawSum = 2+2+4+1 = 9, score = 10 * log2(10) ≈ 33
    expect(result.score).toBeGreaterThan(25);
    expect(result.score).toBeLessThanOrEqual(50);
    expect(result.level).toBe('medium');
  });

  it('caps score at 100', () => {
    const detections = Array.from({ length: 200 }, () => mockDetection('FRENCH_NIR'));
    const result = computePrivacyScore(detections);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it('breaks down detections by type', () => {
    const result = computePrivacyScore([
      mockDetection('PERSON'),
      mockDetection('PERSON'),
      mockDetection('IBAN'),
    ]);
    expect(result.breakdown.byType.PERSON).toBe(2);
    expect(result.breakdown.byType.IBAN).toBe(1);
  });

  it('categorizes detections by confidence', () => {
    const result = computePrivacyScore([
      mockDetection('PERSON', 0.95),
      mockDetection('EMAIL', 0.6),
      mockDetection('PHONE', 0.3),
    ]);
    expect(result.breakdown.byConfidence.high).toBe(1);
    expect(result.breakdown.byConfidence.medium).toBe(1);
    expect(result.breakdown.byConfidence.low).toBe(1);
  });

  it('handles new European ID types with weight 5', () => {
    const result = computePrivacyScore([mockDetection('SPANISH_DNI')]);
    // rawSum = 5, score = 10 * log2(6) ≈ 26
    expect(result.score).toBeGreaterThan(20);
    expect(result.level).toBe('medium');
  });
});
