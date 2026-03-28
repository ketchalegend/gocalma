import type { PiiType } from '../../types/domain';

export interface RegexPattern {
  type: PiiType;
  pattern: RegExp;
  baseConfidence?: number;
  validate?: (match: string) => number | null;
}

/**
 * Luhn algorithm for credit card validation.
 * Returns true if the digit string passes the Luhn check.
 */
export function luhnCheck(digits: string): boolean {
  const nums = digits.replace(/\D/g, '');
  if (nums.length < 13 || nums.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = nums.length - 1; i >= 0; i--) {
    let digit = parseInt(nums[i], 10);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Major Swiss cities for postal code validation */
const SWISS_CITIES = new Set([
  'zürich', 'zurich', 'genève', 'geneve', 'geneva', 'basel', 'bern', 'berne',
  'lausanne', 'winterthur', 'luzern', 'lucerne', 'st. gallen', 'st.gallen',
  'lugano', 'biel', 'bienne', 'thun', 'köniz', 'koeniz', 'la chaux-de-fonds',
  'schaffhausen', 'fribourg', 'chur', 'neuchâtel', 'neuchatel', 'vernier',
  'uster', 'sion', 'sitten', 'lancy', 'emmen', 'yverdon-les-bains', 'zug',
  'kriens', 'rapperswil-jona', 'dübendorf', 'duebendorf', 'dietikon',
  'montreux', 'frauenfeld', 'wetzikon', 'carouge', 'wädenswil', 'waedenswil',
  'aarau', 'wil', 'baden', 'gossau', 'bellinzona', 'olten', 'solothurn',
  'locarno', 'langenthal', 'burgdorf', 'steffisburg', 'davos', 'interlaken',
]);

export const REGEX_PATTERNS: RegexPattern[] = [
  { type: 'EMAIL', pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  {
    type: 'IBAN',
    pattern: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30}\b/g,
    baseConfidence: 0.80,
    validate: (match: string) => {
      // Inline MOD-97: boost confidence if checksum passes, keep at base if not
      const compact = match.replace(/\s+/g, '').toUpperCase();
      const rearranged = compact.slice(4) + compact.slice(0, 4);
      let digits = '';
      for (const ch of rearranged) {
        const code = ch.charCodeAt(0);
        digits += (code >= 65 && code <= 90) ? (code - 55).toString() : ch;
      }
      let remainder = 0;
      for (let i = 0; i < digits.length; i += 7) {
        const chunk = remainder.toString() + digits.slice(i, i + 7);
        remainder = parseInt(chunk, 10) % 97;
      }
      return remainder === 1 ? 0.95 : -1; // -1 = keep at base confidence
    },
  },
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+\d{1,3}|00\d{1,3}|0\d{1,4})[\s()./-]*\d(?:[\d\s()./-]{6,}\d)(?!\w)/g,
    baseConfidence: 0.75,
    validate: (match: string) => {
      if (/^\+\d{1,3}/.test(match.trim())) return 0.90;
      return -1; // keep at base confidence
    },
  },
  { type: 'AVS_NUMBER', pattern: /\b756[.\s]\d{4}[.\s]\d{4}[.\s]\d{2}\b/g },
  {
    type: 'ADDRESS',
    pattern:
      /\b[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ''.-]{2,}\s*(?:str\.?|straße|strasse|weg|gasse|allee|platz|street|st\.|road|rd\.|avenue|ave\.)\s?\d{1,4}[a-zA-Z]?\b/giu,
  },
  {
    type: 'ADDRESS',
    pattern: /\b(\d{4})\s+([A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ]{2,}(?:[.\s-][A-ZÀ-ÖØ-Ý]?[a-zà-öø-ÿ]+)*)\b/gu,
    validate: (match: string) => {
      const cityPart = match.replace(/^\d{4}\s+/, '').toLowerCase();
      // Known Swiss city — accept with high confidence
      if (SWISS_CITIES.has(cityPart)) return 0.92;
      // 4-digit postal codes are Swiss-specific (DE/FR/IT/ES use 5 digits).
      // Reject non-Swiss-city matches to avoid false positives on payroll codes,
      // page numbers, etc. Real Swiss addresses are caught by street-name pattern or context.
      return null;
    },
  },
  { type: 'PATIENT_ID', pattern: /\bPT-\d{6,10}\b/g },
  { type: 'INSURANCE_NUMBER', pattern: /\b(?:HC|KV)-[A-Z]{2}-\d{3}-\d{3}-\d{3}\b/g },
  {
    type: 'ID_NUMBER',
    pattern:
      /\b(?:CLM|TCK)-[A-Z0-9-]{6,}\b|\bCH[-/][A-Z]{3}[-/]\d{4}[-/]\d{6}[-/]?[A-Z]{2}\b|\bSCAN-[A-Z]{3}-\d{4}-\d{2}-\d{5}\b/g,
  },
  // Credit card numbers (Visa, MC, Amex, Discover) with Luhn validation
  {
    type: 'CREDIT_CARD',
    pattern: /\b(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2}|6(?:011|5\d{2}))[\s.-]?\d{4}[\s.-]?\d{4}[\s.-]?\d{1,4}\b/g,
    validate: (match: string) => {
      // Only accept credit cards that pass Luhn checksum
      return luhnCheck(match) ? 0.95 : null;
    },
  },
  // Masked credit cards: **** **** **** 1234
  {
    type: 'CREDIT_CARD',
    pattern: /\*{4}\s?\*{4}\s?\*{4}\s?\d{4}/g,
    baseConfidence: 0.85,
  },
  // IPv4 addresses
  {
    type: 'IP_ADDRESS',
    pattern: /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g,
    baseConfidence: 0.90,
  },
  // Date of birth: DD.MM.YYYY, DD/MM/YYYY, YYYY-MM-DD
  {
    type: 'DATE_OF_BIRTH',
    pattern: /\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{2}-\d{2})\b/g,
    validate: (match: string) => {
      // Extract year and reject implausible birth dates
      const parts = match.split(/[./-]/);
      const yearStr = parts.find(p => p.length === 4);
      if (!yearStr) return 0.50;
      const year = parseInt(yearStr, 10);
      const currentYear = new Date().getFullYear();
      // Reject future years and years too recent to be a birth date (< 5 years old)
      if (year > currentYear - 5) return null;
      // Reject years before 1900
      if (year < 1900) return null;
      return 0.50; // plausible birth date year
    },
  },
  // German written dates: 14. Juli 1991, 3. März 2024
  {
    type: 'DATE_OF_BIRTH',
    pattern: /\b\d{1,2}\.\s?(?:Januar|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|January|February|March|May|June|July|October|December|janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)\s?\d{4}\b/giu,
    baseConfidence: 0.70,
  },
  // Zugangscode / access codes on Swiss government letters
  {
    type: 'ID_NUMBER',
    pattern: /\b(?:Zugangscode|Zugangs-Code|Access[\s-]?Code)[:\s]+([A-Z0-9]{6,20})\b/gi,
    baseConfidence: 0.90,
  },
];
