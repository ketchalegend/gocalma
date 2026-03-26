import type { Detection, PiiType, RiskSeverity } from '../../types/domain';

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
