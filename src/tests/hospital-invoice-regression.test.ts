import { describe, expect, it } from 'vitest';
import { PIIDetector } from '../core/pii/detector';
import type { ExtractedPdf } from '../types/domain';

describe('hospital invoice regression', () => {
  it('keeps the patient name detectable in the hospital invoice layout at UI confidence thresholds', async () => {
    const detector = new PIIDetector();
    const fakePdf: ExtractedPdf = {
      fileName: 'sample_hospital_invoice_synthetic.pdf',
      bytes: new Uint8Array([1, 2, 3]),
      pages: [
        {
          page: 1,
          width: 1000,
          height: 1400,
          text:
            'St. Calma University Hospital Document ID: HINV-2026-03-004812\n' +
            'Billing Department - Synthetic Test Invoice (No Real Data) Page 1 / 2\n' +
            'Issue date: 2026-02-26\n' +
            'Hospital Invoice\n' +
            'Due date: 2026-03-28\n' +
            'Patient Insurance\n' +
            'Name: Lara Meier Provider: HelioCare Insurance AG\n' +
            'DOB: 1991-07-14 Policy No.: HC-CH-992-118-440\n' +
            'Address: Seestrasse 88 Claim No.: CLM-2026-02-771204\n' +
            '8002 Zurich, CH Coverage: Basic + Supplemental\n' +
            'Phone: +41 79 555 01 72 Insured person: Lara Meier\n' +
            'Patient ID: PT-49302817\n' +
            'National ID: 756.9217.4821.09\n' +
            'Clinical Summary (synthetic)\n' +
            'Visit type: Outpatient\n' +
            'Payment Details\n' +
            'IBAN: CH44 3199 9123 0000 5512 8\n' +
            'This document is synthetic and intended for testing PII redaction tools only. St. Calma University Hospital - billing@stcalma.example',
          items: [],
          spans: [],
        },
        {
          page: 2,
          width: 1000,
          height: 1400,
          text: 'For support call +41 44 555 90 10 and reference claim CLM-2026-02-771204 for Lara Meier.',
          items: [],
          spans: [],
        },
      ],
    };

    const detections = await detector.detect(fakePdf, {
      useRegex: true,
      useNER: false,
      minConfidence: 0.8,
    });

    expect(
      detections.some(
        (detection) =>
          detection.type === 'PERSON' &&
          detection.page === 1 &&
          detection.text === 'Lara Meier' &&
          detection.confidence >= 0.8,
      ),
    ).toBe(true);
  });
});
