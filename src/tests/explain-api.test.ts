import { describe, expect, it } from 'vitest';

describe('Detection explain field', () => {
  it('regex detections include explain string', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'Please contact test@example.com for details.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const emailDet = result.find(d => d.type === 'EMAIL');
    expect(emailDet).toBeDefined();
    expect(emailDet!.explain).toBeDefined();
    expect(emailDet!.explain!.length).toBeGreaterThan(0);
  });

  it('context detections include explain string', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'Email: test@example.com is the contact address.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const contextDet = result.find(d => d.source === 'context');
    expect(contextDet).toBeDefined();
    expect(contextDet!.explain).toBeDefined();
    expect(contextDet!.explain).toContain('label');
  });

  it('context scoring appends to explain', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'Bank account IBAN: DE89 3704 0044 0532 0130 00 for payment.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const ibanDet = result.find(d => d.type === 'IBAN');
    expect(ibanDet).toBeDefined();
    expect(ibanDet!.explain).toBeDefined();
    expect(ibanDet!.explain!.length).toBeGreaterThan(0);
  });

  it('deny list detections include explain string', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'The secret project name is Apollo.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false, denyList: [{ term: 'Apollo' }] },
    );
    const denyDet = result.find(d => d.text === 'Apollo');
    expect(denyDet).toBeDefined();
    expect(denyDet!.explain).toContain('deny list');
  });

  it('explain field is optional and does not break existing behavior', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'No PII here, just a plain document.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    // Should work fine with no detections
    expect(result).toBeDefined();
    expect(Array.isArray(result)).toBe(true);
  });
});
