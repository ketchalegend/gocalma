import type { PiiType } from '../../types/domain';

export interface RegexPattern {
  type: PiiType;
  pattern: RegExp;
  baseConfidence?: number;
  validate?: (match: string) => number | null;
  /** If set, the match is only accepted if at least one keyword appears within contextWindowChars of the match (case-insensitive). */
  contextKeywords?: string[];
  /** How many characters before/after the match to search for contextKeywords. Default: 200. */
  contextWindowChars?: number;
  /** Multi-pass priority: 1 = highest (validated), 2 = medium (contextual), 3 = lowest (generic). Default: 2. */
  priority?: 1 | 2 | 3;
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
  { type: 'EMAIL', pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, priority: 1 },
  {
    type: 'IBAN',
    pattern: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30}\b/g,
    baseConfidence: 0.80,
    priority: 1,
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
  // Country-specific phone patterns (higher confidence than generic)
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+41|0041)[\s.-]?(?:\(0\))?[\s.-]?\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}(?!\w)/g,
    priority: 1,
    validate: () => 0.95, // Swiss phone
  },
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+49|0049)[\s.-]?\d{2,5}[\s.-]?\d{3,8}(?:[\s.-]?\d{1,5})?(?!\w)/g,
    priority: 1,
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      return d.length >= 10 && d.length <= 15 ? 0.93 : null; // German phone
    },
  },
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+33|0033)[\s.-]?\d[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{2}(?!\w)/g,
    priority: 1,
    validate: () => 0.93, // French phone
  },
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+39|0039)[\s.-]?\d{2,3}[\s.-]?\d{3,4}[\s.-]?\d{3,4}(?!\w)/g,
    priority: 1,
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      return d.length >= 10 && d.length <= 13 ? 0.93 : null; // Italian phone
    },
  },
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+34|0034)[\s.-]?\d{3}[\s.-]?\d{3}[\s.-]?\d{3}(?!\w)/g,
    priority: 1,
    validate: () => 0.93, // Spanish phone
  },
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+44|0044)[\s.-]?\d{4}[\s.-]?\d{6}(?!\w)/g,
    priority: 1,
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      return d.length >= 10 && d.length <= 13 ? 0.93 : null; // UK phone
    },
  },
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+43|0043)[\s.-]?\d{1,4}[\s.-]?\d{3,10}(?!\w)/g,
    priority: 1,
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      return d.length >= 10 && d.length <= 14 ? 0.93 : null; // Austrian phone
    },
  },
  {
    type: 'PHONE',
    pattern: /(?<!\w)(?:\+\d{1,3}|00\d{1,3}|0\d{1,4})[\s()./-]*\d(?:[\d\s()./-]{6,}\d)(?!\w)/g,
    baseConfidence: 0.75,
    priority: 2,
    validate: (match: string) => {
      if (/^\+\d{1,3}/.test(match.trim())) return 0.90;
      return -1; // keep at base confidence
    },
  },
  { type: 'AVS_NUMBER', pattern: /\b756[.\s]\d{4}[.\s]\d{4}[.\s]\d{2}\b/g, priority: 1 },
  {
    type: 'ADDRESS',
    pattern:
      /\b[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ''.-]{2,}\s*(?:str\.?|straße|strasse|weg|gasse|allee|platz|street|st\.|road|rd\.|avenue|ave\.)\s?\d{1,4}[a-zA-Z]?\b/giu,
    priority: 2,
  },
  // Romance-language addresses: Via/Rue/Calle + street name + number
  {
    type: 'ADDRESS',
    pattern:
      /\b(?:via|viale|corso|piazza|piazzale|vicolo|rue|chemin|boulevard|blvd\.?|calle|carrer|avenida|camino|paseo)\s+[A-ZÀ-ÖØ-Ýa-zà-öø-ÿ''.-]{2,}(?:\s+[A-ZÀ-ÖØ-Ýa-zà-öø-ÿ''.-]{2,}){0,3}\s+(?:n[o.]?\s*)?\d{1,4}[a-zA-Z]?\b/giu,
    priority: 2,
  },
  {
    type: 'ADDRESS',
    pattern: /\b(\d{4})\s+([A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ]{2,}(?:[.\s-][A-ZÀ-ÖØ-Ý]?[a-zà-öø-ÿ]+)*)\b/gu,
    priority: 1,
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
  { type: 'PATIENT_ID', pattern: /\bPT-\d{6,10}\b/g, priority: 1 },
  { type: 'INSURANCE_NUMBER', pattern: /\b(?:HC|KV)-[A-Z]{2}-\d{3}-\d{3}-\d{3}\b/g, priority: 1 },
  {
    type: 'ID_NUMBER',
    pattern:
      /\b(?:CLM|TCK)-[A-Z0-9-]{6,}\b|\bCH[-/][A-Z]{3}[-/]\d{4}[-/]\d{6}[-/]?[A-Z]{2}\b|\bSCAN-[A-Z]{3}-\d{4}-\d{2}-\d{5}\b/g,
    priority: 1,
  },
  // Credit card numbers (Visa, MC, Amex, Discover) with Luhn validation
  {
    type: 'CREDIT_CARD',
    pattern: /\b(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2}|6(?:011|5\d{2}))[\s.-]?\d{4}[\s.-]?\d{4}[\s.-]?\d{1,4}\b/g,
    priority: 1,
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
    priority: 2,
  },
  // IPv4 addresses
  {
    type: 'IP_ADDRESS',
    pattern: /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g,
    baseConfidence: 0.90,
    priority: 2,
  },
  // Date of birth: DD.MM.YYYY, DD/MM/YYYY, YYYY-MM-DD
  {
    type: 'DATE_OF_BIRTH',
    pattern: /\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{2}-\d{2})\b/g,
    priority: 3,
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
    priority: 3,
    pattern: /\b\d{1,2}\.\s?(?:Januar|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|January|February|March|May|June|July|October|December|janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)\s?\d{4}\b/giu,
    baseConfidence: 0.70,
  },
  // Zugangscode / access codes on Swiss government letters
  {
    type: 'ID_NUMBER',
    pattern: /\b(?:Zugangscode|Zugangs-Code|Access[\s-]?Code)[:\s]+([A-Z0-9]{6,20})\b/gi,
    baseConfidence: 0.90,
    priority: 2,
  },

  // === European ID validators (Phase 2) ===

  // French NIR / INSEE number (15 digits, checksum: 97 - (first 13 MOD 97) = last 2)
  {
    type: 'FRENCH_NIR',
    pattern: /\b[12]\d{2}(?:0[1-9]|1[0-2]|[2-9]\d)(?:0[1-9]|[1-8]\d|9[0-5]|2[AB])\d{3}\d{3}\d{2}\b/g,
    priority: 1,
    validate: (match: string) => {
      const clean = match.replace(/\s/g, '').toUpperCase();
      if (clean.length !== 15) return null;
      // Handle Corsica: 2A->19, 2B->18 for checksum computation
      let numStr = clean.slice(0, 13);
      if (numStr.includes('2A')) numStr = numStr.replace('2A', '19');
      if (numStr.includes('2B')) numStr = numStr.replace('2B', '18');
      if (!/^\d{13}$/.test(numStr)) return null;
      const num = BigInt(numStr);
      const key = parseInt(clean.slice(13, 15), 10);
      return 97 - Number(num % 97n) === key ? 0.95 : null;
    },
  },
  // Italian Codice Fiscale (16 chars: 6 letters + 2 digits + 1 letter + 2 digits + 1 letter + 3 digits + 1 check letter)
  {
    type: 'ITALIAN_CF',
    pattern: /\b[A-Z]{6}\d{2}[A-EHLMPR-T]\d{2}[A-Z]\d{3}[A-Z]\b/gi,
    priority: 1,
    validate: (match: string) => {
      const cf = match.toUpperCase();
      if (cf.length !== 16) return null;
      const oddMap: Record<string, number> = {
        '0': 1, '1': 0, '2': 5, '3': 7, '4': 9, '5': 13, '6': 15, '7': 17, '8': 19, '9': 21,
        A: 1, B: 0, C: 5, D: 7, E: 9, F: 13, G: 15, H: 17, I: 19, J: 21,
        K: 2, L: 4, M: 18, N: 20, O: 11, P: 3, Q: 6, R: 8, S: 12, T: 14,
        U: 16, V: 10, W: 22, X: 25, Y: 24, Z: 23,
      };
      const evenMap: Record<string, number> = {
        '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
        A: 0, B: 1, C: 2, D: 3, E: 4, F: 5, G: 6, H: 7, I: 8, J: 9,
        K: 10, L: 11, M: 12, N: 13, O: 14, P: 15, Q: 16, R: 17, S: 18, T: 19,
        U: 20, V: 21, W: 22, X: 23, Y: 24, Z: 25,
      };
      let sum = 0;
      for (let i = 0; i < 15; i++) {
        const c = cf[i];
        sum += (i % 2 === 0) ? (oddMap[c] ?? 0) : (evenMap[c] ?? 0);
      }
      const expected = String.fromCharCode(65 + (sum % 26));
      return cf[15] === expected ? 0.95 : null;
    },
  },
  // Spanish DNI (8 digits + check letter, modulo 23)
  {
    type: 'SPANISH_DNI',
    pattern: /\b\d{8}[A-Z]\b/g,
    priority: 1,
    validate: (match: string) => {
      const clean = match.toUpperCase();
      if (clean.length !== 9) return null;
      const num = parseInt(clean.slice(0, 8), 10);
      const letters = 'TRWAGMYFPDXBNJZSQVHLCKE';
      return clean[8] === letters[num % 23] ? 0.95 : null;
    },
  },
  // UK NINO (2 letters + 6 digits + 1 letter suffix A-D)
  {
    type: 'UK_NINO',
    pattern: /\b[A-CEGHJ-PR-TW-Z]{2}\s?\d{2}\s?\d{2}\s?\d{2}\s?[A-D]\b/gi,
    priority: 1,
    validate: (match: string) => {
      const clean = match.replace(/\s/g, '').toUpperCase();
      if (clean.length !== 9) return null;
      const prefix = clean.slice(0, 2);
      const excluded = ['BG', 'GB', 'NK', 'KN', 'TN', 'NT', 'ZZ'];
      if (excluded.includes(prefix)) return null;
      // Second character cannot be D, F, I, Q, U, V
      if ('DFIQUV'.includes(clean[1])) return null;
      return 0.95;
    },
  },

  // === Context-gated European ID validators ===

  // Dutch BSN (9 digits, 11-proof checksum, context-gated)
  {
    type: 'DUTCH_BSN',
    pattern: /\b\d{9}\b/g,
    priority: 1,
    contextKeywords: ['BSN', 'burgerservicenummer', 'sofinummer', 'burger service'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 9) return null;
      let sum = 0;
      for (let i = 0; i < 8; i++) sum += (9 - i) * parseInt(d[i], 10);
      sum -= parseInt(d[8], 10);
      return sum % 11 === 0 && sum > 0 ? 0.95 : null;
    },
  },
  // UK NHS Number (10 digits, weighted MOD-11, context-gated)
  {
    type: 'UK_NHS',
    pattern: /\b\d{3}\s?\d{3}\s?\d{4}\b/g,
    priority: 1,
    contextKeywords: ['NHS', 'National Health', 'health number', 'NHS number'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 10) return null;
      let sum = 0;
      for (let i = 0; i < 9; i++) sum += parseInt(d[i], 10) * (10 - i);
      const remainder = sum % 11;
      const check = 11 - remainder;
      if (check === 11) return parseInt(d[9], 10) === 0 ? 0.95 : null;
      if (check === 10) return null;
      return parseInt(d[9], 10) === check ? 0.95 : null;
    },
  },
  // German Steuer-IdNr (11 digits, ISO 7064 MOD 11,10, context-gated)
  {
    type: 'GERMAN_STEUER_ID',
    pattern: /\b\d{11}\b/g,
    priority: 1,
    contextKeywords: ['Steuer', 'IdNr', 'Identifikationsnummer', 'Steuer-ID', 'steuerliche'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 11) return null;
      if (d[0] === '0') return null;
      let product = 10;
      for (let i = 0; i < 10; i++) {
        let sum = (parseInt(d[i], 10) + product) % 10;
        if (sum === 0) sum = 10;
        product = (sum * 2) % 11;
      }
      const check = (11 - product) % 10;
      return parseInt(d[10], 10) === check ? 0.95 : null;
    },
  },
  // Belgian National Number (11 digits: YY.MM.DD-XXX.CC, MOD-97, context-gated)
  {
    type: 'BELGIAN_NN',
    pattern: /\b\d{2}[.\-]?\d{2}[.\-]?\d{2}[.\-]?\d{3}[.\-]?\d{2}\b/g,
    priority: 1,
    contextKeywords: ['rijksregister', 'registre national', 'national number', 'nationalnummer'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 11) return null;
      const first9 = parseInt(d.slice(0, 9), 10);
      const check = parseInt(d.slice(9, 11), 10);
      if (97 - (first9 % 97) === check) return 0.95;
      const first9After2000 = parseInt('2' + d.slice(0, 9), 10);
      if (97 - (first9After2000 % 97) === check) return 0.95;
      return null;
    },
  },
  // Portuguese NIF (9 digits, weighted MOD-11, context-gated)
  {
    type: 'PORTUGUESE_NIF',
    pattern: /\b\d{9}\b/g,
    priority: 1,
    contextKeywords: ['NIF', 'contribuinte', 'fiscal'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 9) return null;
      if (d[0] === '0') return null;
      let sum = 0;
      for (let i = 0; i < 8; i++) sum += parseInt(d[i], 10) * (9 - i);
      const remainder = sum % 11;
      const check = remainder < 2 ? 0 : 11 - remainder;
      return parseInt(d[8], 10) === check ? 0.95 : null;
    },
  },
  // Austrian SVNr (10 digits: XXXXDDMMYY, weighted checksum, context-gated)
  {
    type: 'AUSTRIAN_SVNR',
    pattern: /\b\d{10}\b/g,
    priority: 1,
    contextKeywords: ['Sozialversicherung', 'SVNr', 'Versicherungsnummer', 'SV-Nummer'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 10) return null;
      const weights = [3, 7, 9, 0, 5, 8, 4, 2, 1, 6];
      let sum = 0;
      for (let i = 0; i < 10; i++) sum += parseInt(d[i], 10) * weights[i];
      return sum % 11 === parseInt(d[3], 10) ? 0.95 : null;
    },
  },

  // === US & Tech patterns ===

  // US Social Security Number (XXX-XX-XXXX, area code exclusion validation)
  {
    type: 'US_SSN',
    pattern: /\b\d{3}[- ]\d{2}[- ]\d{4}\b/g,
    contextKeywords: ['SSN', 'social security', 'social security number', 'taxpayer'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 9) return null;
      const area = parseInt(d.slice(0, 3), 10);
      const group = parseInt(d.slice(3, 5), 10);
      const serial = parseInt(d.slice(5, 9), 10);
      // Reject invalid area codes
      if (area === 0 || area === 666 || area >= 900) return null;
      if (group === 0 || serial === 0) return null;
      // Reject repeating digits
      if (/^(\d)\1{8}$/.test(d)) return null;
      return 0.95;
    },
  },
  // US Passport Number (9 digits, context-gated)
  {
    type: 'US_PASSPORT',
    pattern: /\b\d{9}\b/g,
    contextKeywords: ['passport', 'passport number', 'passport no', 'travel document'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 9) return null;
      // Reject all-zeros or all-same-digit
      if (/^(\d)\1{8}$/.test(d)) return null;
      return 0.90;
    },
  },
  // UK Passport Number (9 digits, context-gated)
  {
    type: 'UK_PASSPORT',
    pattern: /\b\d{9}\b/g,
    contextKeywords: ['passport', 'HM Passport', 'British passport', 'UK passport'],
    validate: (match: string) => {
      const d = match.replace(/\D/g, '');
      if (d.length !== 9) return null;
      if (/^(\d)\1{8}$/.test(d)) return null;
      return 0.90;
    },
  },
  // AWS Access Key ID (starts with AKIA, 20 alphanumeric chars)
  {
    type: 'AWS_ACCESS_KEY',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    priority: 1,
    validate: () => 0.98,
  },
  // API Keys and tokens (OpenAI, Stripe, GitHub)
  {
    type: 'API_KEY',
    pattern: /\b(?:sk-[a-zA-Z0-9]{20,}|pk_(?:live|test)_[a-zA-Z0-9]{20,}|sk_(?:live|test)_[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|glpat-[a-zA-Z0-9\-_]{20,}|xox[bpras]-[a-zA-Z0-9\-]{10,})\b/g,
    priority: 1,
    validate: () => 0.98,
  },
  // Private key (PEM header detection)
  {
    type: 'PRIVATE_KEY',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g,
    priority: 1,
    validate: () => 0.99,
  },
];
