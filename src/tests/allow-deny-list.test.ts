import { describe, expect, it } from 'vitest';
import type { Detection } from '../types/domain';

function mockDetection(overrides: Partial<Detection>): Detection {
  return {
    id: 'det-0001',
    type: 'PERSON',
    text: 'John Doe',
    page: 1,
    bbox: { x: 0, y: 0, width: 100, height: 12 },
    confidence: 0.9,
    source: 'regex',
    ...overrides,
  };
}

describe('Allow list filtering', () => {
  it('filters out detections matching allow list terms (case-insensitive)', async () => {
    const { filterByAllowList } = await import('../core/pii/detector');

    const detections: Detection[] = [
      mockDetection({ id: 'det-0001', text: 'Acme Corporation', type: 'PERSON' }),
      mockDetection({ id: 'det-0002', text: 'John Doe', type: 'PERSON' }),
      mockDetection({ id: 'det-0003', text: 'Acme Corp', type: 'PERSON' }),
    ];

    const allowList = ['Acme Corporation'];
    const filtered = filterByAllowList(detections, allowList);

    // "Acme Corporation" exact match is filtered. "Acme Corp" is a substring of
    // "Acme Corporation" so it's also filtered. Only "John Doe" remains.
    expect(filtered).toHaveLength(1);
    expect(filtered.map(d => d.id)).toEqual(['det-0002']);
  });

  it('returns all detections when allow list is empty', async () => {
    const { filterByAllowList } = await import('../core/pii/detector');

    const detections: Detection[] = [
      mockDetection({ id: 'det-0001', text: 'John Doe' }),
    ];

    expect(filterByAllowList(detections, [])).toHaveLength(1);
    expect(filterByAllowList(detections, undefined)).toHaveLength(1);
  });

  it('matches allow list terms as substrings of detection text', async () => {
    const { filterByAllowList } = await import('../core/pii/detector');

    const detections: Detection[] = [
      mockDetection({ id: 'det-0001', text: 'Hauptstrasse 12, 8001 Zürich' }),
    ];

    const filtered = filterByAllowList(detections, ['Hauptstrasse 12, 8001 Zürich']);
    expect(filtered).toHaveLength(0);
  });
});

describe('Deny list detection', () => {
  it('creates detections for deny list terms found in text', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Patient Martin Müller was admitted on Monday. Martin Müller signed the form.',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'Martin Müller', type: 'PERSON' as const }];
    const detections = detectDenyListTerms(page, denyList);

    expect(detections).toHaveLength(2);
    expect(detections[0].type).toBe('PERSON');
    expect(detections[0].text).toBe('Martin Müller');
    expect(detections[0].source).toBe('context');
    expect(detections[0].confidence).toBe(0.95);
    expect(detections[1].text).toBe('Martin Müller');
  });

  it('uses ID_NUMBER as default type when type is not specified', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Reference: ABC-12345',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'ABC-12345' }];
    const detections = detectDenyListTerms(page, denyList);

    expect(detections).toHaveLength(1);
    expect(detections[0].type).toBe('ID_NUMBER');
  });

  it('returns empty array when deny list is empty', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1, width: 612, height: 792, text: 'some text', items: [], spans: [],
    };

    expect(detectDenyListTerms(page, [])).toHaveLength(0);
    expect(detectDenyListTerms(page, undefined)).toHaveLength(0);
  });
});

describe('Deny list fuzzy matching', () => {
  it('matches OCR misread of deny list term (1 char substitution)', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Patient Mart1n Müller was admitted.',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'Martin Müller', type: 'PERSON' as const }];
    const detections = detectDenyListTerms(page, denyList, { fuzzy: true });

    expect(detections).toHaveLength(1);
    expect(detections[0].text).toBe('Mart1n Müller');
    expect(detections[0].confidence).toBeLessThan(0.95);
    expect(detections[0].explain).toContain('fuzzy');
  });

  it('does not fuzzy match when fuzzy option is disabled (default)', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Patient Mart1n Müller was admitted.',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'Martin Müller', type: 'PERSON' as const }];
    const detections = detectDenyListTerms(page, denyList);

    expect(detections).toHaveLength(0);
  });

  it('does not fuzzy match terms that are too different', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Patient Xxxxxxx Yyyyyy was admitted.',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'Martin Müller', type: 'PERSON' as const }];
    const detections = detectDenyListTerms(page, denyList, { fuzzy: true });

    expect(detections).toHaveLength(0);
  });

  it('penalizes confidence based on edit distance', async () => {
    const { detectDenyListTerms } = await import('../core/pii/detector');

    const page = {
      page: 1,
      width: 612,
      height: 792,
      text: 'Ref: A8C-12345 in the file',
      items: [],
      spans: [],
    };

    const denyList = [{ term: 'ABC-12345' }];
    const detections = detectDenyListTerms(page, denyList, { fuzzy: true });

    expect(detections).toHaveLength(1);
    expect(detections[0].confidence).toBeLessThan(0.95);
    expect(detections[0].confidence).toBeGreaterThan(0.7);
  });
});
