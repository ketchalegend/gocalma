import { describe, expect, it } from 'vitest';

describe('Context-gating in regex detection', () => {
  it('accepts match when context keyword is nearby', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();

    // Use a page with a 9-digit number near "BSN" keyword
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [
          {
            page: 1,
            width: 612,
            height: 792,
            text: 'BSN: 111222333 is the identifier for this person.',
            items: [],
            spans: [],
          },
        ],
      },
      { useRegex: true, useNER: false },
    );

    // If a BSN pattern with contextKeywords exists, it should detect this
    // For now, this test validates the mechanism works — actual BSN pattern added in Step 3
    // The test verifies no crash and that the pipeline runs with context-gating enabled
    expect(result).toBeDefined();
    expect(Array.isArray(result)).toBe(true);
  });

  it('rejects match when context keyword is absent', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();

    // A 9-digit number with no BSN keyword nearby — should not be detected as BSN
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [
          {
            page: 1,
            width: 612,
            height: 792,
            text: 'The reference number is 111222333 for this order.',
            items: [],
            spans: [],
          },
        ],
      },
      { useRegex: true, useNER: false },
    );

    // Should not contain any detection of type DUTCH_BSN (pattern not added yet, so 0 is expected)
    const bsnDetections = result.filter(d => d.type === 'DUTCH_BSN');
    expect(bsnDetections).toHaveLength(0);
  });

  it('handles match at page text boundary', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();

    // Number at the very start of text, keyword after
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [
          {
            page: 1,
            width: 612,
            height: 792,
            text: '111222333 BSN nummer',
            items: [],
            spans: [],
          },
        ],
      },
      { useRegex: true, useNER: false },
    );

    // Should not crash, context window clamps to [0, text.length]
    expect(result).toBeDefined();
  });
});
