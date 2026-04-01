import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES, getProfile, filterDetectionsByProfile } from '../core/profiles/presets';

describe('Redaction profiles', () => {
  it('has 6 built-in profiles', () => {
    expect(BUILTIN_PROFILES).toHaveLength(6);
  });

  it('full-scan profile has empty enabledTypes (all types)', () => {
    const fullScan = getProfile('full-scan');
    expect(fullScan).toBeDefined();
    expect(fullScan!.enabledTypes).toHaveLength(0);
  });

  it('swiss-dpa profile includes AVS_NUMBER and IBAN', () => {
    const swiss = getProfile('swiss-dpa');
    expect(swiss).toBeDefined();
    expect(swiss!.enabledTypes).toContain('AVS_NUMBER');
    expect(swiss!.enabledTypes).toContain('IBAN');
  });

  it('tech-secrets profile includes AWS_ACCESS_KEY and API_KEY', () => {
    const tech = getProfile('tech-secrets');
    expect(tech).toBeDefined();
    expect(tech!.enabledTypes).toContain('AWS_ACCESS_KEY');
    expect(tech!.enabledTypes).toContain('API_KEY');
    expect(tech!.enabledTypes).toContain('PRIVATE_KEY');
  });

  it('filterDetectionsByProfile returns all for full-scan', () => {
    const detections = [
      { type: 'PERSON', id: '1' },
      { type: 'AWS_ACCESS_KEY', id: '2' },
      { type: 'CREDIT_CARD', id: '3' },
    ];
    const profile = getProfile('full-scan')!;
    const filtered = filterDetectionsByProfile(detections, profile);
    expect(filtered).toHaveLength(3);
  });

  it('filterDetectionsByProfile filters by enabled types', () => {
    const detections = [
      { type: 'PERSON', id: '1' },
      { type: 'AWS_ACCESS_KEY', id: '2' },
      { type: 'CREDIT_CARD', id: '3' },
    ];
    const profile = getProfile('financial')!;
    const filtered = filterDetectionsByProfile(detections, profile);
    expect(filtered).toHaveLength(2); // PERSON and CREDIT_CARD
    expect(filtered.map(d => d.type)).toContain('PERSON');
    expect(filtered.map(d => d.type)).toContain('CREDIT_CARD');
  });

  it('healthcare profile includes patient-relevant types', () => {
    const healthcare = getProfile('healthcare')!;
    expect(healthcare.enabledTypes).toContain('PATIENT_ID');
    expect(healthcare.enabledTypes).toContain('INSURANCE_NUMBER');
    expect(healthcare.enabledTypes).toContain('DATE_OF_BIRTH');
  });
});
