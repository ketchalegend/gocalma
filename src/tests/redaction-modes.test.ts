import { describe, expect, it } from 'vitest';
import { TokenService } from '../core/redaction/token-service';
import type { Detection } from '../types/domain';

const baseDetection: Detection = {
  id: '1',
  type: 'PERSON',
  text: 'Maria Müller',
  page: 1,
  bbox: { x: 0, y: 0, width: 10, height: 10 },
  start: 6,
  end: 18,
  confidence: 1,
  source: 'regex',
};

describe('Redaction Modes', () => {
  describe('mask mode', () => {
    it('masks each word with random first letter and asterisks', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const result = service.tokenizePage(1, text, [baseDetection], 'mask');
      // Should have two masked words with random first chars + asterisks
      expect(result.redactedText).toMatch(/[A-Z]\*{4} [A-Z]\*{5}/);
      // Original text should be gone
      expect(result.redactedText).not.toContain('Maria');
    });
  });

  describe('hash mode', () => {
    it('produces # characters matching text length', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const result = service.tokenizePage(1, text, [baseDetection], 'hash');
      // "Maria Müller" is 12 chars → 12 # characters
      expect(result.redactedText).toContain('############');
    });

    it('produces same hash output for same length input', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const det2: Detection = { ...baseDetection, id: '2', start: 6, end: 18 };
      const r1 = service.tokenizePage(1, text, [baseDetection], 'hash');
      const r2 = service.tokenizePage(2, text, [det2], 'hash');
      // Same length text → same number of # chars
      const hash1 = r1.redactedText.match(/#+/)![0];
      const hash2 = r2.redactedText.match(/#+/)![0];
      expect(hash1.length).toBe(hash2.length);
    });
  });

  describe('highlight mode', () => {
    it('keeps original text unchanged', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const result = service.tokenizePage(1, text, [baseDetection], 'highlight');
      expect(result.redactedText).toContain('Maria Müller');
    });
  });

  describe('synthesize mode', () => {
    it('replaces with fake data', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const result = service.tokenizePage(1, text, [baseDetection], 'synthesize');
      expect(result.redactedText).not.toContain('Maria Müller');
      // Should contain some name-like replacement
      expect(result.redactedText.length).toBeGreaterThan(10);
    });
  });

  describe('redact mode (default)', () => {
    it('uses token format', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const result = service.tokenizePage(1, text, [baseDetection], 'redact');
      expect(result.redactedText).toContain('[PERSON_001]');
    });

    it('default mode is redact', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const result = service.tokenizePage(1, text, [baseDetection]);
      expect(result.redactedText).toContain('[PERSON_001]');
    });
  });

  describe('mappings always store original', () => {
    it('stores original regardless of mode', () => {
      const modes = ['redact', 'mask', 'hash', 'highlight', 'synthesize'] as const;
      for (const mode of modes) {
        const service = new TokenService();
        const text = 'Name: Maria Müller end';
        const result = service.tokenizePage(1, text, [baseDetection], mode);
        expect(result.mappings[0].original).toBe('Maria Müller');
      }
    });
  });
});
