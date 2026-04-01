import type { Detection, PiiType } from '../../types/domain';

interface ContextRule {
  type: PiiType;
  /** Keywords that boost confidence when found near the detection */
  positiveKeywords: string[];
  /** Confidence boost when a positive keyword is found (added to confidence) */
  boost: number;
  /** Confidence penalty when NO positive keyword is found (subtracted from confidence) */
  penalty: number;
  /** Max character distance to search for keywords */
  windowChars: number;
}

const CONTEXT_SCORING_RULES: ContextRule[] = [
  {
    type: 'IBAN',
    positiveKeywords: ['iban', 'bank', 'konto', 'compte', 'account', 'conto', 'cuenta', 'bankkonto', 'bankverbindung'],
    boost: 0.10,
    penalty: 0.15,
    windowChars: 200,
  },
  {
    type: 'CREDIT_CARD',
    positiveKeywords: ['visa', 'mastercard', 'card', 'karte', 'carte', 'tarjeta', 'carta', 'kreditkarte', 'credit', 'debit'],
    boost: 0.10,
    penalty: 0.20,
    windowChars: 200,
  },
  {
    type: 'PHONE',
    positiveKeywords: ['tel', 'phone', 'mobile', 'fax', 'telefon', 'natel', 'handy', 'cellulare', 'téléphone', 'teléfono', 'portable', 'mobil'],
    boost: 0.08,
    penalty: 0, // phones are common enough to not penalize
    windowChars: 150,
  },
  {
    type: 'EMAIL',
    positiveKeywords: ['email', 'e-mail', 'mail', 'kontakt', 'contact', 'correo', 'courriel', 'posta'],
    boost: 0.05,
    penalty: 0,
    windowChars: 150,
  },
  {
    type: 'ADDRESS',
    positiveKeywords: ['address', 'adresse', 'adres', 'dirección', 'indirizzo', 'wohnort', 'domicile', 'résidence', 'residenza', 'domicilio'],
    boost: 0.10,
    penalty: 0,
    windowChars: 150,
  },
  {
    type: 'PERSON',
    positiveKeywords: ['mr', 'mrs', 'ms', 'dr', 'prof', 'herr', 'frau', 'monsieur', 'madame', 'señor', 'señora', 'signor', 'signora', 'name', 'patient', 'insured person', 'recipient', 'nom', 'prenom', 'prénom', 'surname', 'last name'],
    boost: 0.10,
    penalty: 0.10,
    windowChars: 100,
  },
  {
    type: 'DATE_OF_BIRTH',
    positiveKeywords: ['birth', 'born', 'dob', 'geburtsdatum', 'geboren', 'nascita', 'naissance', 'nacimiento', 'geb'],
    boost: 0.15,
    penalty: 0.20,
    windowChars: 150,
  },
  {
    type: 'US_SSN',
    positiveKeywords: ['ssn', 'social security', 'taxpayer', 'tax id'],
    boost: 0.10,
    penalty: 0.25,
    windowChars: 200,
  },
];

/**
 * Apply context-based confidence adjustments to detections.
 * Searches for keywords near each detection and boosts or penalizes confidence.
 * Returns a new array with adjusted confidence values. Does not modify the input.
 */
export function applyContextScoring(
  detections: Detection[],
  pageText: string,
): Detection[] {
  return detections.map(detection => {
    const rule = CONTEXT_SCORING_RULES.find(r => r.type === detection.type);
    if (!rule) return detection;

    // Extract context window around the detection
    const start = detection.start ?? 0;
    const end = detection.end ?? (start + detection.text.length);
    const windowStart = Math.max(0, start - rule.windowChars);
    const windowEnd = Math.min(pageText.length, end + rule.windowChars);
    const window = pageText.slice(windowStart, windowEnd).toLowerCase();

    // Check for positive keywords
    const hasPositive = rule.positiveKeywords.some(kw => window.includes(kw));

    let adjustedConfidence = detection.confidence;
    if (hasPositive) {
      adjustedConfidence = Math.min(1, adjustedConfidence + rule.boost);
      const existingExplain = detection.explain || '';
      if (adjustedConfidence !== detection.confidence) {
        return { ...detection, confidence: Math.round(adjustedConfidence * 100) / 100, explain: existingExplain + ` Context boost: +${rule.boost} (keyword found)` };
      }
      return detection;
    } else if (rule.penalty > 0) {
      adjustedConfidence = Math.max(0.1, adjustedConfidence - rule.penalty);
      const existingExplain = detection.explain || '';
      if (adjustedConfidence !== detection.confidence) {
        return { ...detection, confidence: Math.round(adjustedConfidence * 100) / 100, explain: existingExplain + ` Context penalty: -${rule.penalty} (no keyword)` };
      }
      return detection;
    }

    // Only return a new object if confidence changed
    if (adjustedConfidence === detection.confidence) return detection;
    return { ...detection, confidence: Math.round(adjustedConfidence * 100) / 100 };
  });
}
