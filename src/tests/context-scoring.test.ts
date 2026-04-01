import { describe, expect, it } from 'vitest';
import { applyContextScoring } from '../core/pii/context-scoring';
import type { Detection } from '../types/domain';

function mockDetection(overrides: Partial<Detection>): Detection {
  return {
    id: 'det-001',
    type: 'PERSON',
    text: 'John Doe',
    page: 1,
    bbox: { x: 0, y: 0, width: 100, height: 12 },
    confidence: 0.80,
    source: 'regex',
    start: 50,
    end: 58,
    ...overrides,
  };
}

describe('applyContextScoring', () => {
  it('boosts IBAN confidence when bank keyword is nearby', () => {
    const pageText = 'Please transfer to the following bank account: CH93 0076 2011 6238 5295 7';
    const detections = [mockDetection({
      type: 'IBAN', text: 'CH93 0076 2011 6238 5295 7', start: 47, end: 73, confidence: 0.80,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBeGreaterThan(0.80);
  });

  it('penalizes IBAN confidence when no bank keyword nearby', () => {
    const pageText = 'Reference number CH93 0076 2011 6238 5295 7 for this transaction.';
    const detections = [mockDetection({
      type: 'IBAN', text: 'CH93 0076 2011 6238 5295 7', start: 17, end: 43, confidence: 0.80,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBeLessThan(0.80);
  });

  it('boosts PERSON confidence when salutation is nearby', () => {
    const pageText = 'Dear Mr. John Doe, we are writing to inform you...';
    const detections = [mockDetection({
      type: 'PERSON', text: 'John Doe', start: 9, end: 17, confidence: 0.80,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBeGreaterThan(0.80);
  });

  it('penalizes PERSON confidence when no salutation nearby', () => {
    const pageText = 'The company John Doe LLC was incorporated in 2020.';
    const detections = [mockDetection({
      type: 'PERSON', text: 'John Doe', start: 12, end: 20, confidence: 0.80,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBeLessThan(0.80);
  });

  it('does not modify detections without matching rules', () => {
    const pageText = 'Some random text with a detection.';
    const detections = [mockDetection({
      type: 'IP_ADDRESS', text: '192.168.1.1', start: 10, end: 21, confidence: 0.90,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBe(0.90);
  });

  it('does not boost confidence above 1.0', () => {
    const pageText = 'Bank IBAN: CH93 0076 2011 6238 5295 7 bank account konto';
    const detections = [mockDetection({
      type: 'IBAN', text: 'CH93 0076 2011 6238 5295 7', start: 10, end: 36, confidence: 0.99,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBeLessThanOrEqual(1.0);
  });

  it('does not penalize confidence below 0.1', () => {
    const pageText = 'No context at all for this number';
    const detections = [mockDetection({
      type: 'DATE_OF_BIRTH', text: '01.01.1990', start: 10, end: 20, confidence: 0.20,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBeGreaterThanOrEqual(0.1);
  });

  it('boosts phone confidence when tel keyword is nearby', () => {
    const pageText = 'Telefon: +41 79 555 01 72';
    const detections = [mockDetection({
      type: 'PHONE', text: '+41 79 555 01 72', start: 9, end: 25, confidence: 0.75,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBeGreaterThan(0.75);
  });

  it('does not penalize phone when no keyword (penalty is 0)', () => {
    const pageText = 'Call +41 79 555 01 72 for more info';
    const detections = [mockDetection({
      type: 'PHONE', text: '+41 79 555 01 72', start: 5, end: 21, confidence: 0.75,
    })];
    const result = applyContextScoring(detections, pageText);
    expect(result[0].confidence).toBe(0.75);
  });
});
