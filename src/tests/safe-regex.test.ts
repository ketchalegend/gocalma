import { describe, expect, it } from 'vitest';
import { safeExec } from '../core/pii/safe-regex';

describe('safeExec', () => {
  it('returns all matches for a normal regex', () => {
    const matches = safeExec(/\d+/g, 'abc 123 def 456');
    expect(matches).toHaveLength(2);
    expect(matches[0][0]).toBe('123');
    expect(matches[1][0]).toBe('456');
  });

  it('respects maxMatches limit', () => {
    const text = Array.from({ length: 100 }, (_, i) => `word${i}`).join(' ');
    const matches = safeExec(/word\d+/g, text, 10);
    expect(matches).toHaveLength(10);
    expect(matches[0][0]).toBe('word0');
    expect(matches[9][0]).toBe('word9');
  });

  it('returns empty array for no matches', () => {
    const matches = safeExec(/\d+/g, 'no digits here');
    expect(matches).toHaveLength(0);
  });

  it('truncates input text exceeding maxInputLength', () => {
    const longText = 'a'.repeat(2_000_000) + '123';
    const matches = safeExec(/\d+/g, longText);
    expect(matches).toHaveLength(0);
  });

  it('handles non-global regex by returning first match only', () => {
    const matches = safeExec(/\d+/, '123 456');
    expect(matches).toHaveLength(1);
    expect(matches[0][0]).toBe('123');
  });
});
