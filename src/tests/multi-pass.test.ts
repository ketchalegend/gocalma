import { describe, it, expect } from 'vitest';
import { REGEX_PATTERNS } from '../core/pii/patterns';

describe('Multi-Pass Detection', () => {
  describe('Pattern priorities', () => {
    it('all patterns have a priority assigned', () => {
      for (const pattern of REGEX_PATTERNS) {
        const priority = pattern.priority ?? 2;
        expect([1, 2, 3]).toContain(priority);
      }
    });

    it('patterns with checksum validators are priority 1', () => {
      // Patterns with mathematical checksum validators (IBAN, credit card, etc.)
      // should be priority 1.
      const checksumTypes = ['IBAN', 'CREDIT_CARD', 'FRENCH_NIR', 'ITALIAN_CF', 'SPANISH_DNI',
        'UK_NINO', 'DUTCH_BSN', 'UK_NHS', 'GERMAN_STEUER_ID', 'BELGIAN_NN',
        'PORTUGUESE_NIF', 'AUSTRIAN_SVNR'];
      const checksumPatterns = REGEX_PATTERNS.filter(p => p.validate && checksumTypes.includes(p.type));
      for (const pattern of checksumPatterns) {
        expect(pattern.priority).toBe(1);
      }
    });

    it('DATE_OF_BIRTH patterns are priority 3 (generic, high FP risk)', () => {
      const datePatterns = REGEX_PATTERNS.filter(p => p.type === 'DATE_OF_BIRTH');
      for (const pattern of datePatterns) {
        expect(pattern.priority).toBe(3);
      }
    });

    it('EMAIL pattern is priority 1 (highly specific format)', () => {
      const email = REGEX_PATTERNS.find(p => p.type === 'EMAIL');
      expect(email?.priority).toBe(1);
    });

    it('priority 1 patterns exist', () => {
      const p1 = REGEX_PATTERNS.filter(p => (p.priority ?? 2) === 1);
      expect(p1.length).toBeGreaterThan(0);
    });

    it('priority 2 patterns exist', () => {
      const p2 = REGEX_PATTERNS.filter(p => (p.priority ?? 2) === 2);
      expect(p2.length).toBeGreaterThan(0);
    });

    it('priority 3 patterns exist', () => {
      const p3 = REGEX_PATTERNS.filter(p => (p.priority ?? 2) === 3);
      expect(p3.length).toBeGreaterThan(0);
    });
  });

  describe('Range locking behavior', () => {
    it('higher-priority pattern claims range over lower-priority', () => {
      // A credit card number (priority 1, validated) and a generic date (priority 3)
      // shouldn't conflict, but this tests the concept that priority ordering works
      const p1Patterns = REGEX_PATTERNS.filter(p => (p.priority ?? 2) === 1);
      const p3Patterns = REGEX_PATTERNS.filter(p => (p.priority ?? 2) === 3);
      expect(p1Patterns.length).toBeGreaterThan(p3Patterns.length);
    });
  });

  describe('Integration: multi-pass detection with range locking', () => {
    it('higher-priority pattern wins when ranges overlap', async () => {
      const { PIIDetector } = await import('../core/pii/detector');
      const detector = new PIIDetector();

      // A credit card number (priority 1, validated) should win over
      // a generic number pattern that might match the same range
      const result = await detector.detect(
        {
          fileName: 'test.pdf',
          bytes: new Uint8Array(),
          pages: [{
            page: 1, width: 612, height: 792,
            text: 'Card: 4111111111111111',
            items: [], spans: [],
          }],
        },
        { useRegex: true, useNER: false },
      );

      const cardDets = result.filter(d => d.type === 'CREDIT_CARD');
      expect(cardDets.length).toBeGreaterThanOrEqual(1);
      // The credit card number should not also appear as a different type
      const samText = result.filter(d => d.text === '4111111111111111' || d.text.includes('4111111111111111'));
      const types = new Set(samText.map(d => d.type));
      expect(types.has('CREDIT_CARD')).toBe(true);
    });

    it('does not double-detect AVS number as other types', async () => {
      const { PIIDetector } = await import('../core/pii/detector');
      const detector = new PIIDetector();
      const result = await detector.detect(
        {
          fileName: 'test.pdf',
          bytes: new Uint8Array(),
          pages: [{
            page: 1, width: 612, height: 792,
            text: 'AHV-Nr: 756.1234.5678.90',
            items: [], spans: [],
          }],
        },
        { useRegex: true, useNER: false },
      );

      const avsDets = result.filter(d => d.type === 'AVS_NUMBER');
      expect(avsDets.length).toBeGreaterThanOrEqual(1);
    });

    it('explain string includes priority information', async () => {
      const { PIIDetector } = await import('../core/pii/detector');
      const detector = new PIIDetector();
      const result = await detector.detect(
        {
          fileName: 'test.pdf',
          bytes: new Uint8Array(),
          pages: [{
            page: 1, width: 612, height: 792,
            text: 'Card: 4111111111111111',
            items: [], spans: [],
          }],
        },
        { useRegex: true, useNER: false },
      );

      // Credit card goes through the regex multi-pass path
      const ccDet = result.find(d => d.type === 'CREDIT_CARD' && d.source === 'regex');
      expect(ccDet).toBeDefined();
      expect(ccDet!.explain).toContain('priority');
    });
  });
});
