import type { RedactionProfile } from '../../types/domain';

export const BUILTIN_PROFILES: RedactionProfile[] = [
  {
    id: 'full-scan',
    name: 'Full Scan',
    description: 'Detect all PII types. Maximum coverage.',
    enabledTypes: [], // empty = all types enabled
    defaultMode: 'redact',
  },
  {
    id: 'swiss-dpa',
    name: 'Swiss DPA',
    description: 'Swiss data protection: AVS numbers, Swiss addresses, IBANs, names, phones, emails.',
    enabledTypes: ['PERSON', 'ADDRESS', 'AVS_NUMBER', 'IBAN', 'PHONE', 'EMAIL', 'DATE_OF_BIRTH', 'INSURANCE_NUMBER', 'PATIENT_ID'],
    defaultMode: 'redact',
  },
  {
    id: 'eu-gdpr',
    name: 'EU GDPR',
    description: 'European data protection: all European IDs, names, addresses, contact info.',
    enabledTypes: [
      'PERSON', 'ADDRESS', 'EMAIL', 'PHONE', 'DATE_OF_BIRTH', 'IBAN',
      'AVS_NUMBER', 'INSURANCE_NUMBER', 'PATIENT_ID',
      'FRENCH_NIR', 'ITALIAN_CF', 'SPANISH_DNI', 'DUTCH_BSN', 'UK_NINO',
      'UK_NHS', 'GERMAN_STEUER_ID', 'BELGIAN_NN', 'PORTUGUESE_NIF', 'AUSTRIAN_SVNR',
    ],
    defaultMode: 'redact',
  },
  {
    id: 'healthcare',
    name: 'Healthcare',
    description: 'Patient data: names, dates, IDs, insurance numbers, addresses. Aligned with HIPAA Safe Harbor.',
    enabledTypes: ['PERSON', 'DATE_OF_BIRTH', 'ADDRESS', 'PHONE', 'EMAIL', 'AVS_NUMBER', 'PATIENT_ID', 'INSURANCE_NUMBER', 'IBAN'],
    defaultMode: 'redact',
    perTypeMode: {
      PERSON: 'mask',
      DATE_OF_BIRTH: 'redact',
      PATIENT_ID: 'redact',
      INSURANCE_NUMBER: 'redact',
    },
  },
  {
    id: 'financial',
    name: 'Financial / PCI-DSS',
    description: 'Financial data: credit cards, IBANs, account numbers, names.',
    enabledTypes: ['CREDIT_CARD', 'IBAN', 'PERSON', 'ADDRESS', 'PHONE', 'EMAIL'],
    defaultMode: 'redact',
    perTypeMode: {
      CREDIT_CARD: 'redact',
      IBAN: 'hash',
      PERSON: 'mask',
    },
  },
  {
    id: 'tech-secrets',
    name: 'Tech Secrets',
    description: 'API keys, access tokens, private keys, credentials.',
    enabledTypes: ['AWS_ACCESS_KEY', 'API_KEY', 'PRIVATE_KEY', 'EMAIL', 'IP_ADDRESS'],
    defaultMode: 'redact',
  },
];

export function getProfile(id: string): RedactionProfile | undefined {
  return BUILTIN_PROFILES.find(p => p.id === id);
}

export function filterDetectionsByProfile(
  detections: { type: string }[],
  profile: RedactionProfile,
): typeof detections {
  if (profile.enabledTypes.length === 0) return detections; // full scan = all types
  const enabledSet = new Set(profile.enabledTypes);
  return detections.filter(d => enabledSet.has(d.type as any));
}
