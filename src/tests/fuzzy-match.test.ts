import { describe, expect, it } from 'vitest';
import { levenshtein, fuzzyMatch } from '../core/pii/fuzzy-match';

describe('levenshtein', () => {
  it('returns 0 for identical strings', () => {
    expect(levenshtein('hello', 'hello')).toBe(0);
  });

  it('returns length of other string when one is empty', () => {
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('abc', '')).toBe(3);
  });

  it('counts single character substitution', () => {
    expect(levenshtein('cat', 'bat')).toBe(1);
  });

  it('counts single character insertion', () => {
    expect(levenshtein('cat', 'cats')).toBe(1);
  });

  it('counts single character deletion', () => {
    expect(levenshtein('cats', 'cat')).toBe(1);
  });

  it('handles multiple edits', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
  });

  it('is case-sensitive', () => {
    expect(levenshtein('ABC', 'abc')).toBe(3);
  });
});

describe('fuzzyMatch', () => {
  it('returns exact match with distance 0', () => {
    const result = fuzzyMatch('Martin Müller', 'Martin Müller');
    expect(result).toEqual({ matched: true, distance: 0 });
  });

  it('matches OCR misread within threshold (diacritics normalized)', () => {
    const result = fuzzyMatch('Muller', 'Müller', 1);
    expect(result).toEqual({ matched: true, distance: 0 });
  });

  it('matches OCR misread with substitution', () => {
    const result = fuzzyMatch('J0hn', 'John', 1);
    expect(result).toEqual({ matched: true, distance: 1 });
  });

  it('rejects strings beyond threshold', () => {
    const result = fuzzyMatch('completely', 'different', 2);
    expect(result.matched).toBe(false);
  });

  it('uses adaptive threshold based on term length when not specified', () => {
    const short = fuzzyMatch('cat', 'bat');
    expect(short.matched).toBe(true);

    const medium = fuzzyMatch('Muler', 'Muller');
    expect(medium.matched).toBe(true);

    const long = fuzzyMatch('Matin Muler', 'Martin Muller');
    expect(long.matched).toBe(true);
  });

  it('rejects matches that exceed adaptive threshold', () => {
    const result = fuzzyMatch('axx', 'abc');
    expect(result.matched).toBe(false);
  });

  it('is case-insensitive', () => {
    const result = fuzzyMatch('JOHN DOE', 'john doe');
    expect(result).toEqual({ matched: true, distance: 0 });
  });
});
