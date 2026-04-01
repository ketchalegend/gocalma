import { describe, it, expect } from 'vitest';
import { adjustConfidence, computeDomainBoosts } from '../core/pii/context-rules';

describe('Context Rules', () => {
  describe('adjustConfidence', () => {
    it('boosts IBAN confidence when bank keywords are nearby', () => {
      const text = 'Please transfer to IBAN bank account CH93 0076 2011 6238 5295 7';
      const start = 19; // "IBAN"
      const end = 60;
      const result = adjustConfidence('IBAN', 0.80, text, start, end);
      expect(result).toBeGreaterThan(0.80);
      expect(result).toBeLessThanOrEqual(1.0);
    });

    it('penalizes IBAN confidence when no financial keywords nearby', () => {
      const text = 'Random number sequence CH93 0076 2011 6238 5295 7 appears here in data';
      const start = 23;
      const end = 49;
      const result = adjustConfidence('IBAN', 0.80, text, start, end);
      expect(result).toBeLessThan(0.80);
    });

    it('boosts PHONE confidence when tel keyword nearby', () => {
      const text = 'Tel: +41 44 123 45 67';
      const result = adjustConfidence('PHONE', 0.75, text, 5, 21);
      expect(result).toBeGreaterThan(0.75);
    });

    it('does not penalize PHONE when no keywords (penalty is 0)', () => {
      const text = 'Call me at +41 44 123 45 67 please';
      const result = adjustConfidence('PHONE', 0.75, text, 11, 27);
      // penalty is 0 for PHONE, so confidence should stay same or boost from domain
      expect(result).toBe(0.75);
    });

    it('boosts PERSON confidence when salutation nearby', () => {
      const text = 'Herr Max Mustermann wohnt in Zürich';
      const result = adjustConfidence('PERSON', 0.85, text, 5, 20);
      expect(result).toBeGreaterThan(0.85);
    });

    it('penalizes PERSON confidence when company keywords nearby', () => {
      const text = 'Firma ABC GmbH verwaltet die Daten';
      const result = adjustConfidence('PERSON', 0.85, text, 6, 14);
      expect(result).toBeLessThan(0.85);
    });

    it('boosts DATE_OF_BIRTH when birth keywords nearby', () => {
      const text = 'Geburtsdatum: 14.07.1991';
      const result = adjustConfidence('DATE_OF_BIRTH', 0.50, text, 14, 24);
      expect(result).toBeGreaterThan(0.50);
    });

    it('penalizes DATE_OF_BIRTH when no birth context', () => {
      const text = 'Bestelldatum 14.07.2024 und Rechnungsnummer 12345';
      const result = adjustConfidence('DATE_OF_BIRTH', 0.50, text, 13, 23);
      expect(result).toBeLessThan(0.50);
    });

    it('returns unchanged confidence for unknown PII type', () => {
      const text = 'Some text here PT-123456 in document';
      const result = adjustConfidence('PATIENT_ID', 0.90, text, 15, 24);
      expect(result).toBe(0.90);
    });

    it('applies domain boosts when provided', () => {
      const domainBoosts = new Map<string, number>([['PATIENT_ID', 0.1]]) as Map<any, number>;
      const text = 'Patient record PT-123456';
      const result = adjustConfidence('PATIENT_ID', 0.90, text, 15, 24, domainBoosts);
      expect(result).toBeCloseTo(1.0);
    });

    it('clamps confidence to [0, 1]', () => {
      // Heavy boost on already high confidence
      const text = 'Bank IBAN konto account transfer CH93 0076 2011 6238 5295 7';
      const result = adjustConfidence('IBAN', 0.95, text, 36, 58);
      expect(result).toBeLessThanOrEqual(1.0);
      expect(result).toBeGreaterThanOrEqual(0);
    });

    it('handles multilingual keywords (German)', () => {
      const text = 'Überweisen Sie den Betrag an Konto CH93007620116238529571';
      const result = adjustConfidence('IBAN', 0.80, text, 29, 55);
      expect(result).toBeGreaterThan(0.80);
    });

    it('handles multilingual keywords (French)', () => {
      const text = 'Le compte bancaire est FR76 3000 6000 0112 3456 7890 189';
      const result = adjustConfidence('IBAN', 0.80, text, 24, 55);
      expect(result).toBeGreaterThan(0.80);
    });
  });

  describe('computeDomainBoosts', () => {
    it('returns medical domain boosts when 3+ medical terms present', () => {
      const text = 'The patient was admitted to the hospital for treatment of a diagnosis requiring immediate care.';
      const boosts = computeDomainBoosts(text);
      expect(boosts.get('PATIENT_ID')).toBe(0.1);
      expect(boosts.get('PERSON')).toBe(0.1);
      expect(boosts.get('DATE_OF_BIRTH')).toBe(0.1);
    });

    it('returns financial domain boosts when 3+ financial terms present', () => {
      const text = 'Invoice for payment via bank transfer to the account listed below.';
      const boosts = computeDomainBoosts(text);
      expect(boosts.get('IBAN')).toBe(0.1);
      expect(boosts.get('CREDIT_CARD')).toBe(0.1);
    });

    it('returns empty map when fewer than 3 domain terms', () => {
      const text = 'Hello world, this is a simple document with no domain keywords.';
      const boosts = computeDomainBoosts(text);
      expect(boosts.size).toBe(0);
    });

    it('returns insurance domain boosts for insurance documents', () => {
      const text = 'Versicherung police Prämie für Ihre Assurance mit folgender Nummer.';
      const boosts = computeDomainBoosts(text);
      expect(boosts.get('INSURANCE_NUMBER')).toBe(0.1);
    });
  });
});
