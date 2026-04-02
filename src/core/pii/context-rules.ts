import type { PiiType } from '../../types/domain';

/**
 * Proximity-based context rules for confidence adjustment.
 * After a detection is found, we examine surrounding text for keywords
 * that either confirm or weaken the detection.
 */

export interface ContextRule {
  type: PiiType;
  /** Keywords that boost confidence when found near the detection */
  positiveKeywords: string[];
  /** Max word distance for positive keywords */
  positiveWindowWords: number;
  /** Confidence boost when positive keywords are found */
  boost: number;
  /** Confidence penalty when no positive keywords are found. 0 = no penalty. */
  penalty: number;
  /** Keywords that reduce confidence when found near the detection */
  negativeKeywords?: string[];
  /** Penalty applied when negative keywords are found */
  negativePenalty?: number;
}

/**
 * Multilingual proximity context rules per PII type.
 * Keywords cover EN, DE, FR, IT, ES for European coverage.
 */
export const CONTEXT_RULES: ContextRule[] = [
  {
    type: 'IBAN',
    positiveKeywords: [
      'iban', 'bank', 'konto', 'compte', 'account', 'kontonummer',
      'banque', 'banca', 'banco', 'überweisen', 'virement', 'transfer',
      'zahlung', 'paiement', 'pagamento', 'pago',
    ],
    positiveWindowWords: 8,
    boost: 0.15,
    penalty: 0.2,
  },
  {
    type: 'AVS_NUMBER',
    positiveKeywords: [
      'social security', 'ssn', 'ahv', 'avs', 'sozialversicherung',
      'assurance sociale', 'assicurazione sociale', 'seguridad social',
      'ahv-nr', 'avs-nr', 'versichertennummer',
    ],
    positiveWindowWords: 8,
    boost: 0.25,
    penalty: 0.3,
  },
  {
    type: 'CREDIT_CARD',
    positiveKeywords: [
      'visa', 'mastercard', 'card', 'karte', 'carte', 'credit',
      'debit', 'kreditkarte', 'carta', 'tarjeta', 'amex', 'discover',
      'payment', 'zahlung', 'paiement',
    ],
    positiveWindowWords: 8,
    boost: 0.2,
    penalty: 0.25,
  },
  {
    type: 'PHONE',
    positiveKeywords: [
      'tel', 'phone', 'mobile', 'fax', 'telefon', 'natel', 'handy',
      'téléphone', 'telefono', 'teléfono', 'cellulare', 'móvil',
      'anrufen', 'appeler', 'chiamare', 'llamar',
    ],
    positiveWindowWords: 5,
    boost: 0.15,
    penalty: 0,
  },
  {
    type: 'PERSON',
    positiveKeywords: [
      'mr', 'mrs', 'ms', 'dr', 'prof', 'herr', 'frau',
      'monsieur', 'madame', 'mademoiselle', 'signor', 'signora',
      'señor', 'señora', 'name', 'nom', 'nombre', 'vorname',
      'nachname', 'prénom', 'cognome', 'apellido',
    ],
    positiveWindowWords: 3,
    boost: 0.2,
    penalty: 0,
    negativeKeywords: ['company', 'firma', 'société', 'gmbh', 'ag', 'sa', 'srl', 'ltd', 'inc', 'corp'],
    negativePenalty: 0.15,
  },
  {
    type: 'EMAIL',
    positiveKeywords: [
      'email', 'e-mail', 'mail', 'kontakt', 'contact', 'courriel',
      'correo', 'posta', 'schreiben', 'écrire',
    ],
    positiveWindowWords: 5,
    boost: 0.1,
    penalty: 0,
  },
  {
    type: 'ADDRESS',
    positiveKeywords: [
      'address', 'adresse', 'adress', 'strasse', 'rue', 'via', 'calle',
      'wohnort', 'domicile', 'residenza', 'domicilio', 'anschrift',
      'postfach', 'boîte postale', 'casella postale', 'apartado',
    ],
    positiveWindowWords: 5,
    boost: 0.15,
    penalty: 0,
  },
  {
    type: 'DATE_OF_BIRTH',
    positiveKeywords: [
      'born', 'birth', 'geboren', 'geburtsdatum', 'geb', 'née', 'nee',
      'naissance', 'nascita', 'nacimiento', 'date of birth', 'dob',
      'geburtstag', 'birthday',
    ],
    positiveWindowWords: 5,
    boost: 0.25,
    penalty: 0.15,
  },
];

/** Index for fast lookup by PII type */
const rulesByType = new Map<PiiType, ContextRule>();
for (const rule of CONTEXT_RULES) {
  rulesByType.set(rule.type, rule);
}

/**
 * Domain vocabulary sets. If 3+ terms from a domain appear on a page,
 * related PII types get a small boost.
 */
interface DomainVocab {
  keywords: string[];
  boostedTypes: PiiType[];
  boost: number;
}

const DOMAIN_VOCABULARIES: DomainVocab[] = [
  {
    keywords: ['patient', 'diagnosis', 'treatment', 'hospital', 'clinic', 'medical', 'doctor', 'arzt', 'klinik', 'krankenhaus', 'hôpital', 'ospedale'],
    boostedTypes: ['PATIENT_ID', 'PERSON', 'DATE_OF_BIRTH', 'INSURANCE_NUMBER'],
    boost: 0.1,
  },
  {
    keywords: ['invoice', 'payment', 'account', 'bank', 'transfer', 'rechnung', 'zahlung', 'facture', 'fattura'],
    boostedTypes: ['IBAN', 'CREDIT_CARD'],
    boost: 0.1,
  },
  {
    keywords: ['passport', 'visa', 'border', 'immigration', 'reisepass', 'passeport', 'passaporto'],
    boostedTypes: ['ID_NUMBER', 'PERSON', 'DATE_OF_BIRTH'],
    boost: 0.1,
  },
  {
    keywords: ['insurance', 'policy', 'versicherung', 'assurance', 'assicurazione', 'seguro', 'prämie', 'prime'],
    boostedTypes: ['INSURANCE_NUMBER', 'AVS_NUMBER', 'PERSON'],
    boost: 0.1,
  },
];

/**
 * Extract ~N words before and after a position in text.
 * Returns the window as lowercase string.
 */
function extractWordWindow(text: string, start: number, end: number, windowWords: number): string {
  // Expand to word boundaries, counting words
  let windowStart = start;
  let wordCount = 0;
  while (windowStart > 0 && wordCount < windowWords) {
    windowStart--;
    if (/\s/.test(text[windowStart])) wordCount++;
  }

  let windowEnd = end;
  wordCount = 0;
  while (windowEnd < text.length && wordCount < windowWords) {
    windowEnd++;
    if (/\s/.test(text[windowEnd - 1])) wordCount++;
  }

  return text.slice(windowStart, windowEnd).toLowerCase();
}

/**
 * Compute domain boost for a page. Counts how many domain vocabulary terms
 * appear in the page text. If 3+, returns a boost for the related PII types.
 */
export function computeDomainBoosts(pageText: string): Map<PiiType, number> {
  const boosts = new Map<PiiType, number>();
  const lowerText = pageText.toLowerCase();

  for (const domain of DOMAIN_VOCABULARIES) {
    const matchCount = domain.keywords.filter(kw => lowerText.includes(kw)).length;
    if (matchCount >= 3) {
      for (const type of domain.boostedTypes) {
        const existing = boosts.get(type) ?? 0;
        boosts.set(type, Math.max(existing, domain.boost));
      }
    }
  }

  return boosts;
}

/**
 * Adjust detection confidence based on proximity context rules.
 * Returns the adjusted confidence, clamped to [0, 1].
 */
export function adjustConfidence(
  type: PiiType,
  baseConfidence: number,
  text: string,
  start: number,
  end: number,
  domainBoosts?: Map<PiiType, number>,
): number {
  const rule = rulesByType.get(type);
  if (!rule) {
    // No context rule for this type, apply domain boost only
    const domainBoost = domainBoosts?.get(type) ?? 0;
    return Math.min(1, Math.max(0, baseConfidence + domainBoost));
  }

  let adjusted = baseConfidence;
  const window = extractWordWindow(text, start, end, rule.positiveWindowWords);

  // Check positive keywords
  const hasPositive = rule.positiveKeywords.some(kw => window.includes(kw));
  if (hasPositive) {
    adjusted += rule.boost;
  } else if (rule.penalty > 0) {
    adjusted -= rule.penalty;
  }

  // Check negative keywords
  if (rule.negativeKeywords && rule.negativePenalty) {
    const hasNegative = rule.negativeKeywords.some(kw => window.includes(kw));
    if (hasNegative) {
      adjusted -= rule.negativePenalty;
    }
  }

  // Domain vocabulary boost
  const domainBoost = domainBoosts?.get(type) ?? 0;
  adjusted += domainBoost;

  return Math.min(1, Math.max(0, adjusted));
}
