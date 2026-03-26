import { describe, expect, it } from 'vitest';
import { createKeyFilePayload, decryptKeyFilePayload, decryptOriginalPdfBytes } from '../core/security/key-manager';
import type { TokenMappingEntry } from '../types/domain';

describe('Password-protected key files', () => {
  const mapping: TokenMappingEntry[] = [
    { token: '[PERSON_001]', original: 'Test Person', type: 'PERSON', page: 1, start: 3, end: 16 },
  ];
  const originalPdf = new TextEncoder().encode('source-pdf');
  const redactedPdf = new TextEncoder().encode('redacted-pdf');

  it('creates and decrypts without password (backward compat)', async () => {
    const payload = await createKeyFilePayload(mapping, originalPdf, redactedPdf, 'test.pdf');
    expect(payload.version).toBe('1.2.0');
    expect(payload.passwordProtected).toBeFalsy();

    const restored = await decryptKeyFilePayload(payload);
    expect(restored).toEqual(mapping);
  });

  it('creates and decrypts with password', async () => {
    const password = 'mySecurePassword123!';
    const payload = await createKeyFilePayload(mapping, originalPdf, redactedPdf, 'test.pdf', password);

    expect(payload.passwordProtected).toBe(true);
    expect(payload.salt).toBeTruthy();
    // keyMaterial is now wrapped — not the raw key
    expect(payload.keyMaterial).toBeTruthy();

    const restored = await decryptKeyFilePayload(payload, password);
    expect(restored).toEqual(mapping);
  });

  it('rejects wrong password', async () => {
    const password = 'correct-password';
    const payload = await createKeyFilePayload(mapping, originalPdf, redactedPdf, 'test.pdf', password);

    await expect(decryptKeyFilePayload(payload, 'wrong-password')).rejects.toThrow();
  });

  it('rejects missing password on protected file', async () => {
    const payload = await createKeyFilePayload(mapping, originalPdf, redactedPdf, 'test.pdf', 'pass');

    await expect(decryptKeyFilePayload(payload)).rejects.toThrow('password-protected');
  });

  it('decrypts original PDF with password', async () => {
    const password = 'test-pass';
    const payload = await createKeyFilePayload(mapping, originalPdf, redactedPdf, 'test.pdf', password);

    const restoredPdf = await decryptOriginalPdfBytes(payload, password);
    expect(Array.from(restoredPdf)).toEqual(Array.from(originalPdf));
  });
});
