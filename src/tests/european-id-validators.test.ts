import { describe, expect, it } from 'vitest';
import { REGEX_PATTERNS } from '../core/pii/patterns';

function getValidator(type: string) {
  const pattern = REGEX_PATTERNS.find(p => p.type === type);
  if (!pattern?.validate) throw new Error(`No validator found for ${type}`);
  return pattern.validate;
}

describe('French NIR validator', () => {
  const validate = getValidator('FRENCH_NIR');

  it('accepts valid French NIR', () => {
    // 1 (male) 85 (born 1985) 01 (January) 75 (Paris) 012 (commune) 456 (order) key=97-(1850175012456 mod 97)
    // Real known-valid NIR: 2 69 05 49 588 157 80
    expect(validate('269054958815780')).toBe(0.95);
  });

  it('rejects NIR with wrong checksum', () => {
    expect(validate('269054958815799')).toBeNull();
  });

  it('rejects NIR that is too short', () => {
    expect(validate('26905495881')).toBeNull();
  });

  it('accepts valid NIR with known test value', () => {
    // Standard test NIR: 1 53 01 13 012 456 key
    // 97 - (1530113012456 % 97) = 97 - 15 = 82
    expect(validate('153011301245682')).toBe(0.95);
  });
});

describe('Italian Codice Fiscale validator', () => {
  const validate = getValidator('ITALIAN_CF');

  it('accepts valid Codice Fiscale', () => {
    // RSSMRA85M01H501 → check letter Q
    expect(validate('RSSMRA85M01H501Q')).toBe(0.95);
  });

  it('rejects CF with wrong check letter', () => {
    expect(validate('RSSMRA85M01H501A')).toBeNull();
  });

  it('rejects CF that is too short', () => {
    expect(validate('RSSMRA85M01H50')).toBeNull();
  });
});

describe('Spanish DNI validator', () => {
  const validate = getValidator('SPANISH_DNI');

  it('accepts valid DNI', () => {
    // 12345678 mod 23 = 14 → letter Z
    expect(validate('12345678Z')).toBe(0.95);
  });

  it('rejects DNI with wrong letter', () => {
    expect(validate('12345678A')).toBeNull();
  });

  it('accepts another valid DNI', () => {
    // 00000000 mod 23 = 0 → letter T
    expect(validate('00000000T')).toBe(0.95);
  });
});

describe('UK NINO validator', () => {
  const validate = getValidator('UK_NINO');

  it('accepts valid NINO', () => {
    expect(validate('AB123456A')).toBe(0.95);
  });

  it('rejects excluded prefix BG', () => {
    expect(validate('BG123456A')).toBeNull();
  });

  it('rejects excluded prefix GB', () => {
    expect(validate('GB123456A')).toBeNull();
  });

  it('rejects NINO with D as second character', () => {
    expect(validate('AD123456A')).toBeNull();
  });

  it('accepts NINO with spaces', () => {
    expect(validate('AB 12 34 56 A')).toBe(0.95);
  });
});

describe('Dutch BSN validator', () => {
  const validate = getValidator('DUTCH_BSN');

  it('accepts valid BSN', () => {
    // 111222333: 9*1+8*1+7*1+6*2+5*2+4*2+3*3+2*3-1*3 = 9+8+7+12+10+8+9+6-3 = 66, 66%11=0
    expect(validate('111222333')).toBe(0.95);
  });

  it('rejects BSN with wrong checksum', () => {
    expect(validate('111222334')).toBeNull();
  });
});

describe('UK NHS Number validator', () => {
  const validate = getValidator('UK_NHS');

  it('accepts valid NHS number', () => {
    // 943 476 5919: compute weighted sum
    // 9*10+4*9+3*8+4*7+7*6+6*5+5*4+9*3+1*2 = 90+36+24+28+42+30+20+27+2 = 299
    // 299%11=2, check=11-2=9, last digit=9 ✓
    expect(validate('9434765919')).toBe(0.95);
  });

  it('rejects NHS number with wrong check digit', () => {
    expect(validate('9434765910')).toBeNull();
  });
});

describe('German Steuer-IdNr validator', () => {
  const validate = getValidator('GERMAN_STEUER_ID');

  it('rejects IdNr starting with 0', () => {
    expect(validate('01234567890')).toBeNull();
  });

  it('accepts valid Steuer-IdNr', () => {
    // Known test: 65929970489 (German test ID)
    expect(validate('65929970489')).toBe(0.95);
  });

  it('rejects Steuer-IdNr with wrong check digit', () => {
    expect(validate('65929970480')).toBeNull();
  });
});

describe('Belgian National Number validator', () => {
  const validate = getValidator('BELGIAN_NN');

  it('accepts valid Belgian NN (born before 2000)', () => {
    // 85.07.15-123-XX: first 9 = 850715123, 97 - (850715123 % 97) = 97
    expect(validate('85071512397')).toBe(0.95);
  });

  it('rejects Belgian NN with wrong check', () => {
    expect(validate('85071512399')).toBeNull();
  });
});

describe('Portuguese NIF validator', () => {
  const validate = getValidator('PORTUGUESE_NIF');

  it('accepts valid NIF', () => {
    // 123456789: 1*9+2*8+3*7+4*6+5*5+6*4+7*3+8*2 = 9+16+21+24+25+24+21+16 = 156
    // 156%11=2, check=11-2=9, last digit=9 ✓
    expect(validate('123456789')).toBe(0.95);
  });

  it('rejects NIF starting with 0', () => {
    expect(validate('012345678')).toBeNull();
  });
});

describe('Austrian SVNr validator', () => {
  const validate = getValidator('AUSTRIAN_SVNR');

  it('accepts valid SVNr', () => {
    // 1237 010180: weights [3,7,9,0,5,8,4,2,1,6]
    // 1*3+2*7+3*9+7*0+0*5+1*8+0*4+1*2+8*1+0*6 = 3+14+27+0+0+8+0+2+8+0 = 62
    // 62%11=7, d[3]=7 ✓
    expect(validate('1237010180')).toBe(0.95);
  });

  it('rejects SVNr with wrong check', () => {
    expect(validate('1230010180')).toBeNull();
  });
});

describe('Integration: validators detect IDs in flowing text', () => {
  it('detects Spanish DNI in a paragraph', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'El titular con DNI 12345678Z autoriza el trámite.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const dniDetections = result.filter(d => d.type === 'SPANISH_DNI');
    expect(dniDetections.length).toBeGreaterThanOrEqual(1);
    expect(dniDetections[0].text).toBe('12345678Z');
  });

  it('detects Dutch BSN when keyword is nearby', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'BSN: 111222333. Dit is uw burgerservicenummer.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const bsnDetections = result.filter(d => d.type === 'DUTCH_BSN');
    expect(bsnDetections.length).toBeGreaterThanOrEqual(1);
  });

  it('does NOT detect Dutch BSN without keyword', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'Order reference: 111222333 for delivery.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const bsnDetections = result.filter(d => d.type === 'DUTCH_BSN');
    expect(bsnDetections).toHaveLength(0);
  });

  it('detects UK NINO in a paragraph', async () => {
    const { PIIDetector } = await import('../core/pii/detector');
    const detector = new PIIDetector();
    const result = await detector.detect(
      {
        fileName: 'test.pdf',
        bytes: new Uint8Array(),
        pages: [{
          page: 1, width: 612, height: 792,
          text: 'National Insurance Number: AB123456A. Please verify.',
          items: [], spans: [],
        }],
      },
      { useRegex: true, useNER: false },
    );
    const ninoDetections = result.filter(d => d.type === 'UK_NINO');
    expect(ninoDetections.length).toBeGreaterThanOrEqual(1);
  });
});
