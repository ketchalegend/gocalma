import { describe, expect, it } from 'vitest';
import { luhnCheck, REGEX_PATTERNS } from '../core/pii/patterns';

describe('Credit Card Detection', () => {
  describe('luhnCheck', () => {
    it('validates known good card numbers', () => {
      expect(luhnCheck('4111111111111111')).toBe(true); // Visa test
      expect(luhnCheck('5500000000000004')).toBe(true); // MC test
      expect(luhnCheck('340000000000009')).toBe(true);  // Amex test
      expect(luhnCheck('6011000000000004')).toBe(true); // Discover test
    });

    it('rejects invalid card numbers', () => {
      expect(luhnCheck('1234567890123456')).toBe(false);
      expect(luhnCheck('0000000000000000')).toBe(true); // all zeros passes Luhn
      expect(luhnCheck('12345')).toBe(false); // too short
    });

    it('handles card numbers with separators', () => {
      expect(luhnCheck('4111 1111 1111 1111')).toBe(true);
      expect(luhnCheck('4111-1111-1111-1111')).toBe(true);
    });
  });

  describe('CREDIT_CARD pattern', () => {
    const patterns = REGEX_PATTERNS.filter(p => p.type === 'CREDIT_CARD');

    it('matches Visa numbers', () => {
      const pattern = new RegExp(patterns[0].pattern.source, patterns[0].pattern.flags);
      expect('4111111111111111'.match(pattern)).toBeTruthy();
      expect('4111 1111 1111 1111'.match(pattern)).toBeTruthy();
    });

    it('matches Mastercard numbers', () => {
      const pattern = new RegExp(patterns[0].pattern.source, patterns[0].pattern.flags);
      expect('5500000000000004'.match(pattern)).toBeTruthy();
    });

    it('matches masked card numbers', () => {
      const pattern = new RegExp(patterns[1].pattern.source, patterns[1].pattern.flags);
      expect('**** **** **** 1234'.match(pattern)).toBeTruthy();
      expect('****************1234'.match(pattern)).toBeTruthy();
    });
  });

  describe('IP_ADDRESS pattern', () => {
    const base = REGEX_PATTERNS.find(p => p.type === 'IP_ADDRESS')!.pattern;

    it('matches valid IPv4 addresses', () => {
      expect(new RegExp(base.source, base.flags).test('192.168.1.1')).toBe(true);
      expect(new RegExp(base.source, base.flags).test('10.0.0.1')).toBe(true);
      expect(new RegExp(base.source, base.flags).test('255.255.255.255')).toBe(true);
    });

    it('rejects invalid IPs', () => {
      expect(new RegExp(base.source, base.flags).test('256.1.1.1')).toBe(false);
      expect(new RegExp(base.source, base.flags).test('1.2.3')).toBe(false);
    });
  });

  describe('DATE_OF_BIRTH patterns', () => {
    const dobPatterns = REGEX_PATTERNS.filter(p => p.type === 'DATE_OF_BIRTH');

    it('matches DD.MM.YYYY format', () => {
      const src = dobPatterns[0].pattern;
      expect(new RegExp(src.source, src.flags).test('14.07.1991')).toBe(true);
      expect(new RegExp(src.source, src.flags).test('01/12/2000')).toBe(true);
      expect(new RegExp(src.source, src.flags).test('2024-03-26')).toBe(true);
    });

    it('matches German written dates', () => {
      const src = dobPatterns[1].pattern;
      expect(new RegExp(src.source, src.flags).test('14. Juli 1991')).toBe(true);
      expect(new RegExp(src.source, src.flags).test('3. März 2024')).toBe(true);
      expect(new RegExp(src.source, src.flags).test('1. January 2000')).toBe(true);
    });
  });
});
