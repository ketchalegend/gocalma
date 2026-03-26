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
    it('masks each word preserving first character', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const result = service.tokenizePage(1, text, [baseDetection], 'mask');
      expect(result.redactedText).toContain('M****');
      expect(result.redactedText).toContain('M*****');
    });
  });

  describe('hash mode', () => {
    it('produces a hash starting with #', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const result = service.tokenizePage(1, text, [baseDetection], 'hash');
      expect(result.redactedText).toMatch(/#[0-9a-f]{6}/);
    });

    it('produces same hash for same input', () => {
      const service = new TokenService();
      const text = 'Name: Maria Müller end';
      const det2: Detection = { ...baseDetection, id: '2', start: 6, end: 18 };
      const r1 = service.tokenizePage(1, text, [baseDetection], 'hash');
      // Same service instance → same salt → same hash
      const r2 = service.tokenizePage(2, text, [det2], 'hash');
      const hash1 = r1.redactedText.match(/#[0-9a-f]{6}/)![0];
      const hash2 = r2.redactedText.match(/#[0-9a-f]{6}/)![0];
      expect(hash1).toBe(hash2);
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
