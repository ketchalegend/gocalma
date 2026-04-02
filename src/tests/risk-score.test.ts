import { describe, expect, it } from 'vitest';
import { computeRiskScore, riskSeverity } from '../core/redaction/risk-score';
import type { Detection } from '../types/domain';

function makeDetection(type: Detection['type']): Detection {
  return {
    id: '1',
    type,
    text: 'test',
    page: 1,
    bbox: { x: 0, y: 0, width: 10, height: 10 },
    confidence: 1,
    source: 'regex',
  };
}

describe('Risk Score', () => {
  it('returns 0 for no detections', () => {
    expect(computeRiskScore([])).toBe(0);
  });

  it('weights high-risk types correctly', () => {
    const detections = [makeDetection('AVS_NUMBER'), makeDetection('IBAN')];
    expect(computeRiskScore(detections)).toBe(8); // 4 + 4
  });

  it('weights medium-risk types correctly', () => {
    const detections = [makeDetection('PATIENT_ID'), makeDetection('CREDIT_CARD')];
    expect(computeRiskScore(detections)).toBe(6); // 3 + 3
  });

  it('weights low-risk types correctly', () => {
    const detections = [makeDetection('EMAIL'), makeDetection('PHONE')];
    expect(computeRiskScore(detections)).toBe(2); // 1 + 1
  });

  it('computes mixed risk correctly', () => {
    const detections = [
      makeDetection('AVS_NUMBER'),  // 4
      makeDetection('PERSON'),       // 2
      makeDetection('EMAIL'),        // 1
    ];
    expect(computeRiskScore(detections)).toBe(7);
  });
});

describe('Risk Severity', () => {
  it('returns clean for 0', () => {
    expect(riskSeverity(0)).toBe('clean');
  });

  it('returns low for 1-5', () => {
    expect(riskSeverity(1)).toBe('low');
    expect(riskSeverity(5)).toBe('low');
  });

  it('returns medium for 6-15', () => {
    expect(riskSeverity(6)).toBe('medium');
    expect(riskSeverity(15)).toBe('medium');
  });

  it('returns high for 16-30', () => {
    expect(riskSeverity(16)).toBe('high');
    expect(riskSeverity(30)).toBe('high');
  });

  it('returns critical for 31+', () => {
    expect(riskSeverity(31)).toBe('critical');
    expect(riskSeverity(100)).toBe('critical');
  });
});
