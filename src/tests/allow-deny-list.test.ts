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

    expect(filtered).toHaveLength(2);
    expect(filtered.map(d => d.id)).toEqual(['det-0002', 'det-0003']);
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
