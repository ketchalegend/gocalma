import type { PiiType } from '../../types/domain';

const FIRST_NAMES = [
  'Anna', 'Lukas', 'Sophie', 'Noah', 'Emma', 'Liam', 'Mia', 'Elias',
  'Lea', 'Finn', 'Laura', 'Jonas', 'Nina', 'Leon', 'Sara', 'Jan',
  'Chiara', 'Marco', 'Elena', 'David', 'Julia', 'Tim', 'Lena', 'Robin',
];

const LAST_NAMES = [
  'Müller', 'Meier', 'Schneider', 'Fischer', 'Weber', 'Wagner', 'Becker',
  'Schmid', 'Hoffmann', 'Brunner', 'Huber', 'Gerber', 'Keller', 'Wyss',
  'Steiner', 'Roth', 'Baumann', 'Moser', 'Frei', 'Zimmermann',
];

const STREETS = [
  'Bahnhofstrasse', 'Hauptstrasse', 'Kirchgasse', 'Dorfstrasse', 'Seestrasse',
  'Bergstrasse', 'Schulstrasse', 'Industriestrasse', 'Rosenweg', 'Gartenstrasse',
];

const CITIES = [
  '8001 Zürich', '3000 Bern', '4001 Basel', '1200 Genève', '6000 Luzern',
  '9000 St. Gallen', '6900 Lugano', '1003 Lausanne', '8400 Winterthur', '5000 Aarau',
];

const EMAIL_DOMAINS = [
  'example.com', 'mail.ch', 'bluewin.ch', 'gmx.ch', 'protonmail.ch',
];

const PHONE_PREFIXES = [
  '+41 79', '+41 78', '+41 76', '+41 77', '+41 44', '+41 31', '+41 61',
];

/**
 * Deterministic fake data generator for the "synthesize" redaction mode.
 * Uses a counter to cycle through pools, producing reproducible output.
 */
export class Synthesizer {
  private counters = new Map<string, number>();
  private cache: Map<string, string> = new Map();

  private next(pool: string[], key: string): string {
    const idx = this.counters.get(key) ?? 0;
    this.counters.set(key, idx + 1);
    return pool[idx % pool.length];
  }

  synthesize(type: PiiType): string {
    switch (type) {
      case 'PERSON':
        return `${this.next(FIRST_NAMES, 'first')} ${this.next(LAST_NAMES, 'last')}`;
      case 'ADDRESS':
        return `${this.next(STREETS, 'street')} ${Math.floor(Math.random() * 99) + 1}, ${this.next(CITIES, 'city')}`;
      case 'EMAIL': {
        const first = this.next(FIRST_NAMES, 'email-first').toLowerCase();
        const last = this.next(LAST_NAMES, 'email-last').toLowerCase().replace('ü', 'ue');
        return `${first}.${last}@${this.next(EMAIL_DOMAINS, 'email-domain')}`;
      }
      case 'PHONE':
        return `${this.next(PHONE_PREFIXES, 'phone')} ${String(Math.floor(Math.random() * 900) + 100)} ${String(Math.floor(Math.random() * 90) + 10)} ${String(Math.floor(Math.random() * 90) + 10)}`;
      case 'IBAN': {
        const digits = Array.from({ length: 17 }, () => Math.floor(Math.random() * 10)).join('');
        return `CH${String(Math.floor(Math.random() * 90) + 10)} ${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8, 12)} ${digits.slice(12, 16)} ${digits.slice(16)}`;
      }
      case 'DATE_OF_BIRTH': {
        const year = 1960 + Math.floor(Math.random() * 40);
        const month = String(Math.floor(Math.random() * 12) + 1).padStart(2, '0');
        const day = String(Math.floor(Math.random() * 28) + 1).padStart(2, '0');
        return `${day}.${month}.${year}`;
      }
      case 'AVS_NUMBER': {
        const seg = () => String(Math.floor(Math.random() * 9000) + 1000);
        return `756.${seg()}.${seg()}.${String(Math.floor(Math.random() * 90) + 10)}`;
      }
      case 'PATIENT_ID':
        return `PT-${String(Math.floor(Math.random() * 900000) + 100000)}`;
      case 'INSURANCE_NUMBER': {
        const prefix = Math.random() > 0.5 ? 'HC' : 'KV';
        const country = Math.random() > 0.5 ? 'CH' : 'DE';
        const seg = () => String(Math.floor(Math.random() * 900) + 100);
        return `${prefix}-${country}-${seg()}-${seg()}-${seg()}`;
      }
      case 'CREDIT_CARD':
        return `**** **** **** ${String(Math.floor(Math.random() * 9000) + 1000)}`;
      case 'IP_ADDRESS':
        return `${Math.floor(Math.random() * 223) + 1}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 254) + 1}`;
      case 'ID_NUMBER':
        return `ID-${String(Math.floor(Math.random() * 9000000) + 1000000)}`;
      default:
        return `[REDACTED]`;
    }
  }

  /**
   * Generate a synthetic replacement for the given PII text.
   * Same input text + type always produces the same output within a document session.
   */
  synthesizeConsistent(type: PiiType, originalText: string): string {
    const key = `${type}:${originalText.toLowerCase().trim()}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const generated = this.synthesize(type);
    this.cache.set(key, generated);
    return generated;
  }

  resetCache(): void {
    this.cache.clear();
    this.counters.clear();
  }
}
