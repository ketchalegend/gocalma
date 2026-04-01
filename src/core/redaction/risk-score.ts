import type { Detection, PiiType, PrivacyScore, RiskSeverity } from '../../types/domain';

const RISK_WEIGHTS: Record<PiiType, number> = {
  AVS_NUMBER: 4,
  IBAN: 4,
  ID_NUMBER: 4,
  PATIENT_ID: 3,
  INSURANCE_NUMBER: 3,
  CREDIT_CARD: 3,
  PERSON: 2,
  ADDRESS: 2,
  DATE_OF_BIRTH: 2,
  EMAIL: 1,
  PHONE: 1,
  IP_ADDRESS: 1,
  FRENCH_NIR: 5,
  ITALIAN_CF: 5,
  SPANISH_DNI: 5,
  DUTCH_BSN: 5,
  UK_NINO: 5,
  UK_NHS: 5,
  GERMAN_STEUER_ID: 5,
  BELGIAN_NN: 5,
  PORTUGUESE_NIF: 5,
  AUSTRIAN_SVNR: 5,
  US_SSN: 5,
  US_PASSPORT: 5,
  UK_PASSPORT: 5,
  AWS_ACCESS_KEY: 4,
  API_KEY: 4,
  PRIVATE_KEY: 4,
  FACE: 3,
  SIGNATURE: 3,
};

export function computeRiskScore(detections: Detection[]): number {
  return detections.reduce((sum, d) => sum + (RISK_WEIGHTS[d.type] ?? 1), 0);
}

export function riskSeverity(score: number): RiskSeverity {
  if (score === 0) return 'clean';
  if (score <= 5) return 'low';
  if (score <= 15) return 'medium';
  if (score <= 30) return 'high';
  return 'critical';
}

function privacyLevel(score: number): RiskSeverity {
  if (score === 0) return 'clean';
  if (score <= 25) return 'low';
  if (score <= 50) return 'medium';
  if (score <= 75) return 'high';
  return 'critical';
}

export function computePrivacyScore(detections: Detection[]): PrivacyScore {
  const rawSum = detections.reduce((sum, d) => sum + (RISK_WEIGHTS[d.type] ?? 1), 0);
  const score = rawSum === 0 ? 0 : Math.min(100, Math.round(10 * Math.log2(rawSum + 1)));

  const byType: Partial<Record<PiiType, number>> = {};
  for (const d of detections) {
    byType[d.type] = (byType[d.type] ?? 0) + 1;
  }

  let high = 0, medium = 0, low = 0;
  for (const d of detections) {
    if (d.confidence >= 0.8) high++;
    else if (d.confidence >= 0.5) medium++;
    else low++;
  }

  return {
    score,
    level: privacyLevel(score),
    breakdown: { byType, byConfidence: { high, medium, low } },
  };
}
