import { describe, expect, it } from 'vitest';
import { REGEX_PATTERNS } from '../core/pii/patterns';

function getValidator(type: string) {
  const pattern = REGEX_PATTERNS.find(p => p.type === type);
  if (!pattern?.validate) throw new Error(`No validator found for ${type}`);
  return pattern.validate;
}

describe('US SSN validator', () => {
  const validate = getValidator('US_SSN');

  it('accepts valid SSN', () => {
    expect(validate('123-45-6789')).toBe(0.95);
  });

  it('rejects area code 000', () => {
    expect(validate('000-45-6789')).toBeNull();
  });

  it('rejects area code 666', () => {
    expect(validate('666-45-6789')).toBeNull();
  });

  it('rejects area code 900+', () => {
    expect(validate('900-45-6789')).toBeNull();
  });

  it('rejects group 00', () => {
    expect(validate('123-00-6789')).toBeNull();
  });

  it('rejects serial 0000', () => {
    expect(validate('123-45-0000')).toBeNull();
  });

  it('rejects repeating digits', () => {
    expect(validate('111-11-1111')).toBeNull();
  });
});

describe('AWS Access Key detection', () => {
  it('matches valid AWS access key format', () => {
    const pattern = REGEX_PATTERNS.find(p => p.type === 'AWS_ACCESS_KEY');
    expect(pattern).toBeDefined();
    const regex = new RegExp(pattern!.pattern.source, pattern!.pattern.flags);
    expect(regex.test('AKIAIOSFODNN7EXAMPLE')).toBe(true);
  });

  it('does not match invalid prefix', () => {
    const pattern = REGEX_PATTERNS.find(p => p.type === 'AWS_ACCESS_KEY');
    const regex = new RegExp(pattern!.pattern.source, pattern!.pattern.flags);
    expect(regex.test('BKIAIOSFODNN7EXAMPLE')).toBe(false);
  });
});

describe('API Key detection', () => {
  it('matches OpenAI key format', () => {
    const pattern = REGEX_PATTERNS.find(p => p.type === 'API_KEY');
    const regex = new RegExp(pattern!.pattern.source, pattern!.pattern.flags);
    expect(regex.test('sk-abcdefghijklmnopqrstuvwxyz1234')).toBe(true);
  });

  it('matches GitHub PAT format', () => {
    const pattern = REGEX_PATTERNS.find(p => p.type === 'API_KEY');
    const regex = new RegExp(pattern!.pattern.source, pattern!.pattern.flags);
    expect(regex.test('ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij')).toBe(true);
  });

  it('matches Stripe live key', () => {
    const pattern = REGEX_PATTERNS.find(p => p.type === 'API_KEY');
    const regex = new RegExp(pattern!.pattern.source, pattern!.pattern.flags);
    expect(regex.test('sk_live_abcdefghijklmnopqrstuvwxyz')).toBe(true);
  });
});

describe('Private Key detection', () => {
  it('matches RSA private key header', () => {
    const pattern = REGEX_PATTERNS.find(p => p.type === 'PRIVATE_KEY');
    const regex = new RegExp(pattern!.pattern.source, pattern!.pattern.flags);
    expect(regex.test('-----BEGIN RSA PRIVATE KEY-----')).toBe(true);
  });

  it('matches generic private key header', () => {
    const pattern = REGEX_PATTERNS.find(p => p.type === 'PRIVATE_KEY');
    const regex = new RegExp(pattern!.pattern.source, pattern!.pattern.flags);
    expect(regex.test('-----BEGIN PRIVATE KEY-----')).toBe(true);
  });
});

describe('Country-specific phone patterns', () => {
  it('matches Swiss phone +41', () => {
    const swissPatterns = REGEX_PATTERNS.filter(p => p.type === 'PHONE' && p.pattern.source.includes('41'));
    expect(swissPatterns.length).toBeGreaterThan(0);
    const regex = new RegExp(swissPatterns[0].pattern.source, swissPatterns[0].pattern.flags);
    expect(regex.test('+41 79 555 01 72')).toBe(true);
  });

  it('matches German phone +49', () => {
    const dePatterns = REGEX_PATTERNS.filter(p => p.type === 'PHONE' && p.pattern.source.includes('49'));
    expect(dePatterns.length).toBeGreaterThan(0);
    const regex = new RegExp(dePatterns[0].pattern.source, dePatterns[0].pattern.flags);
    expect(regex.test('+49 30 1234567')).toBe(true);
  });

  it('matches French phone +33', () => {
    const frPatterns = REGEX_PATTERNS.filter(p => p.type === 'PHONE' && p.pattern.source.includes('33'));
    expect(frPatterns.length).toBeGreaterThan(0);
    const regex = new RegExp(frPatterns[0].pattern.source, frPatterns[0].pattern.flags);
    expect(regex.test('+33 1 23 45 67 89')).toBe(true);
  });
});

describe('Integration: US SSN in flowing text', () => {
  it('detects SSN with SSN keyword nearby', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'Social Security Number: 123-45-6789. Please keep this confidential.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const ssnDetections = result.filter(d => d.type === 'US_SSN');
    expect(ssnDetections.length).toBeGreaterThanOrEqual(1);
    expect(ssnDetections[0].text).toBe('123-45-6789');
  });

  it('does NOT detect SSN without keyword', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'Reference number: 123-45-6789 for this order.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const ssnDetections = result.filter(d => d.type === 'US_SSN');
    expect(ssnDetections).toHaveLength(0);
  });
});
