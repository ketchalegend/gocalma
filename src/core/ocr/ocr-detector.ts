import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker } from 'tesseract.js';
import type { Detection, ExtractedPdf, PiiType } from '../../types/domain';
import { REGEX_PATTERNS } from '../pii/patterns';

interface OcrOptions {
  language?: string;
  minWordConfidence?: number;
  minLineConfidence?: number;
  minPageTextLength?: number;
}

interface OcrWord {
  text: string;
  confidence?: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

interface OcrLine {
  text: string;
  confidence?: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  words?: OcrWord[];
}

interface OcrDetectionInput {
  pageNumber: number;
  pageWidth: number;
  pageHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  lines: OcrLine[];
  debug?: boolean;
}

interface OcrLineRule {
  type: PiiType;
  pattern: RegExp;
  valueGroup: number;
  confidence: number;
}

interface OcrAdjacentLabelRule {
  type: PiiType;
  labelPattern: RegExp;
  confidence: number;
  normalizeValue?: (value: string) => string;
}

const OCR_LABEL_SEPARATOR = '(?:\\s*[:.\\-]\\s*|\\s+)';

let detectionId = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ocrWorker: any = null;
const OCR_LANG_PATH = new URL(
  `${import.meta.env.BASE_URL}tessdata`,
  window.location.origin,
).toString();

const OCR_DEBUG = typeof import.meta !== 'undefined' && !!import.meta.env?.DEV;
function ocrLog(...args: unknown[]) { if (OCR_DEBUG) console.log(...args); }
function ocrWarn(...args: unknown[]) { if (OCR_DEBUG) console.warn(...args); }

function nextId() {
  detectionId += 1;
  return `ocr-${detectionId.toString().padStart(4, '0')}`;
}

function classifyWord(word: string): PiiType | null {
  for (const rule of REGEX_PATTERNS) {
    const regex = new RegExp(
      `^(?:${rule.pattern.source})$`,
      rule.pattern.flags.replace('g', ''),
    );
    if (regex.test(word.trim())) {
      if (rule.type === 'PHONE') {
        const trimmed = word.trim();
        const digitsOnly = trimmed.replace(/\D/g, '');
        // OCR frequently turns decree/reference numbers into bare digit "phones".
        // Keep structured phone words (+, 00, separators), but reject plain digit blobs here.
        if (/^\d+$/.test(trimmed) && !trimmed.startsWith('00') && digitsOnly.length >= 8) {
          continue;
        }
      }
      return rule.type;
    }
  }
  return null;
}

const PERSON_LABEL =
  'full name|name|nom|pr[eé]nom(?:\\(s\\))?|prenom(?:\\(s\\))?|recipient|empf[a\u00e4]nger|kontoinhaber|account holder' +
  '|patient(?: name)?|emergency contact|treating physician|arzt' +
  '|m[e\u00e9]decin|medico';

const PERSON_VALUE =
  "(?:(?:dr|mr|mrs|ms|prof|frau|herr)\\.?\\s+)?[A-Z\u00c0-\u00d6\u00d8-\u00dd][\\p{L}''.\\x2d]{1,30}" +
  "(?:\\s*,?\\s*[A-Z\u00c0-\u00d6\u00d8-\u00dd][\\p{L}''.\\x2d]{1,30}){0,4}";

const DOB_LABEL =
  'date of birth|dob|geburtsdatum(?:\\s+und\\s+-?ort)?|fecha de nacimiento|date de naissance|date/naissance|data di nascita';

const PHONE_LABEL = 'phone|telefon|tel\\.?|telefono|t[e\u00e9]l[e\u00e9]phone|kontaktdaten';

const EMAIL_LABEL =
  'e-?mail|correo(?: electr[o\u00f3]nico)?|courriel|posta elettronica';

const INSURANCE_LABEL =
  'insurance no\\.?|insurance number|policy no\\.?|versicherungsnummer|versicherungs-?nr\\.?';

const PASSPORT_LABEL =
  'passport(?: no\\.?)?|pass(?:port)?[-\\s]?nr\\.?|document id|ausweis[-\\s]?nr\\.?|matricule|student id|id etudiant';

const ADDRESS_LABEL =
  'address|adresse|direcci[o\u00f3]n|indirizzo|lieu de naissance|lieu/naissance|place of birth|anschrift';
const OCR_LINE_RULES: OcrLineRule[] = [
  {
    type: 'PERSON',
    pattern: new RegExp(
      `\\b(${PERSON_LABEL})${OCR_LABEL_SEPARATOR}(${PERSON_VALUE})`,
      'giu',
    ),
    valueGroup: 2,
    confidence: 0.93,
  },
  {
    type: 'ADDRESS',
    pattern:
      new RegExp(
        `\\b(${ADDRESS_LABEL})${OCR_LABEL_SEPARATOR}([^\\n]{4,120})`,
        'giu',
      ),
    valueGroup: 2,
    confidence: 0.92,
  },
  {
    type: 'DATE_OF_BIRTH',
    pattern: new RegExp(
      `\\b(${DOB_LABEL})${OCR_LABEL_SEPARATOR}((?:[0-3]?\\d[./-][01]?\\d[./-](?:19|20)?\\d{2})|(?:(?:19|20)\\d{2}-\\d{2}-\\d{2}))`,
      'giu',
    ),
    valueGroup: 2,
    confidence: 0.95,
  },
  {
    type: 'PHONE',
    pattern: new RegExp(
      `\\b(${PHONE_LABEL})${OCR_LABEL_SEPARATOR}(\\+?\\d[\\d\\s()./-]{7,}\\d)`,
      'giu',
    ),
    valueGroup: 2,
    confidence: 0.94,
  },
  {
    type: 'EMAIL',
    pattern: new RegExp(
      `\\b(${EMAIL_LABEL})${OCR_LABEL_SEPARATOR}([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,})`,
      'giu',
    ),
    valueGroup: 2,
    confidence: 0.95,
  },
  {
    type: 'IBAN',
    pattern: new RegExp(`\\b(iban)${OCR_LABEL_SEPARATOR}([A-Z]{2}\\d{2}(?:\\s?[A-Z0-9]){11,30})`, 'giu'),
    valueGroup: 2,
    confidence: 0.98,
  },
  {
    type: 'INSURANCE_NUMBER',
    pattern: new RegExp(
      `\\b(${INSURANCE_LABEL})${OCR_LABEL_SEPARATOR}([A-Z]{2,6}(?:-[A-Z]{2,6})?(?:-\\d{2,6}){1,4}|[A-Z]{2,6}\\d{6,})`,
      'giu',
    ),
    valueGroup: 2,
    confidence: 0.96,
  },
  {
    type: 'ID_NUMBER',
    pattern: new RegExp(
      `\\b(${PASSPORT_LABEL})${OCR_LABEL_SEPARATOR}([A-Z0-9]{2,40})`,
      'giu',
    ),
    valueGroup: 2,
    confidence: 0.95,
  },
];

const OCR_ADJACENT_LABEL_RULES: OcrAdjacentLabelRule[] = [
  {
    type: 'PERSON',
    labelPattern: new RegExp(`^\\s*(?:${PERSON_LABEL})\\s*[:.\\-]*\\s*$`, 'iu'),
    confidence: 0.93,
  },
  {
    type: 'DATE_OF_BIRTH',
    labelPattern: new RegExp(`^\\s*(?:${DOB_LABEL})\\s*[:.\\-]*\\s*$`, 'iu'),
    confidence: 0.95,
  },
  {
    type: 'ADDRESS',
    labelPattern: new RegExp(`^\\s*(?:${ADDRESS_LABEL})\\s*[:.\\-]*\\s*$`, 'iu'),
    confidence: 0.92,
    normalizeValue: normalizeOcrAddressValue,
  },
  {
    type: 'PHONE',
    labelPattern: new RegExp(`^\\s*(?:${PHONE_LABEL})\\s*[:.\\-]*\\s*$`, 'iu'),
    confidence: 0.94,
  },
  {
    type: 'EMAIL',
    labelPattern: new RegExp(`^\\s*(?:${EMAIL_LABEL})\\s*[:.\\-]*\\s*$`, 'iu'),
    confidence: 0.95,
  },
  {
    type: 'INSURANCE_NUMBER',
    labelPattern: new RegExp(`^\\s*(?:${INSURANCE_LABEL})\\s*[:.\\-]*\\s*$`, 'iu'),
    confidence: 0.96,
  },
  {
    type: 'ID_NUMBER',
    labelPattern: new RegExp(`^\\s*(?:${PASSPORT_LABEL})\\s*[:.\\-]*\\s*$`, 'iu'),
    confidence: 0.95,
  },
];

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

function createBBoxFromOcrBbox(
  bbox: { x0: number; y0: number; x1: number; y1: number },
  pageWidth: number,
  pageHeight: number,
  canvasWidth: number,
  canvasHeight: number,
) {
  const xScale = pageWidth / canvasWidth;
  const yScale = pageHeight / canvasHeight;
  const x = bbox.x0 * xScale;
  const y = pageHeight - bbox.y1 * yScale;
  const width = Math.max((bbox.x1 - bbox.x0) * xScale, 12);
  const height = Math.max((bbox.y1 - bbox.y0) * yScale, 10);
  return { x, y, width, height };
}

function findValueWordBBoxInLine(
  line: OcrLine,
  value: string,
): { x0: number; y0: number; x1: number; y1: number } | null {
  const words = line.words ?? [];
  if (words.length === 0) return null;
  const wanted = value
    .split(/\s+/)
    .map((token) => normalizeForMatch(token))
    .filter(Boolean);

  if (wanted.length === 0) return null;

    const normalizedWords = words.map((word) => normalizeForMatch(word.text));
    for (let i = 0; i <= normalizedWords.length - wanted.length; i += 1) {
      const slice = normalizedWords.slice(i, i + wanted.length);
      const matches = wanted.every(
        (token, idx) => {
          const candidate = slice[idx];
          if (!candidate) return false;
          return candidate.includes(token) || token.includes(candidate);
        },
      );
      if (!matches) continue;
      const matchedWords = words.slice(i, i + wanted.length);
    return {
      x0: Math.min(...matchedWords.map((word) => word.bbox.x0)),
      y0: Math.min(...matchedWords.map((word) => word.bbox.y0)),
      x1: Math.max(...matchedWords.map((word) => word.bbox.x1)),
      y1: Math.max(...matchedWords.map((word) => word.bbox.y1)),
    };
  }

  return null;
}

function findValueTextBBoxInLine(
  line: OcrLine,
  value: string,
): { x0: number; y0: number; x1: number; y1: number } | null {
  const lineText = line.text ?? '';
  const exactStart = lineText.toLowerCase().indexOf(value.toLowerCase());
  if (exactStart >= 0) {
    const startRatio = exactStart / Math.max(lineText.length, 1);
    const endRatio =
      (exactStart + value.length) / Math.max(lineText.length, 1);
    const width = line.bbox.x1 - line.bbox.x0;
    return {
      x0: line.bbox.x0 + width * startRatio,
      x1: line.bbox.x0 + width * endRatio,
      y0: line.bbox.y0,
      y1: line.bbox.y1,
    };
  }

  return null;
}

function createDetectionFromOcrLine(
  input: OcrDetectionInput,
  line: OcrLine,
  type: PiiType,
  value: string,
  confidence: number,
  bboxStrategy: 'text-first' | 'word-first' = 'text-first',
): Detection {
  const bbox =
    bboxStrategy === 'word-first'
      ? findValueWordBBoxInLine(line, value) ?? findValueTextBBoxInLine(line, value) ?? line.bbox
      : findValueTextBBoxInLine(line, value) ?? findValueWordBBoxInLine(line, value) ?? line.bbox;
  return {
    id: nextId(),
    type,
    text: value,
    page: input.pageNumber,
    bbox: createBBoxFromOcrBbox(
      bbox,
      input.pageWidth,
      input.pageHeight,
      input.canvasWidth,
      input.canvasHeight,
    ),
    confidence,
    source: 'ocr',
  };
}

function normalizeOcrAddressValue(value: string): string {
  const cleaned = value.trim().replace(/\s+/g, ' ');
  const streetWithNumber = /([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’.-]+(?:\s+[A-ZÀ-ÖØ-Ýa-zÀ-ÖØ-öø-ÿ'’.-]+){0,4}\s+\d{1,4}[A-Za-z]?)/u.exec(cleaned);
  if (streetWithNumber) return streetWithNumber[1].trim();

  const cityLike = /([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’.-]+(?:[-\s][A-ZÀ-ÖØ-Ýa-zÀ-ÖØ-öø-ÿ'’.-]+){0,3})/u.exec(cleaned);
  return cityLike ? cityLike[1].trim() : cleaned;
}

function lineHeight(line: OcrLine): number {
  return Math.max(1, line.bbox.y1 - line.bbox.y0);
}

function lineCenterY(line: OcrLine): number {
  return (line.bbox.y0 + line.bbox.y1) / 2;
}

function debugOcrLog(enabled: boolean | undefined, ...args: unknown[]) {
  if (!enabled) return;
  ocrLog('[OCR][debug]', ...args);
}

function getAdjacentValueLineScore(labelLine: OcrLine, candidate: OcrLine): number | null {
  const sameRowThreshold = Math.max(lineHeight(labelLine), lineHeight(candidate)) * 1.1 + 8;
  const rightGap = candidate.bbox.x0 - labelLine.bbox.x1;
  const sameRow =
    Math.abs(lineCenterY(candidate) - lineCenterY(labelLine)) <= sameRowThreshold &&
    rightGap >= -12 &&
    rightGap <= 360;

  if (sameRow) {
    return Math.max(0, rightGap);
  }

  const belowGap = candidate.bbox.y0 - labelLine.bbox.y1;
  const belowLabel =
    belowGap >= -4 &&
    belowGap <= 90 &&
    Math.abs(candidate.bbox.x0 - labelLine.bbox.x0) <= 220;

  if (belowLabel) {
    return 1000 + belowGap + Math.abs(candidate.bbox.x0 - labelLine.bbox.x0);
  }

  return null;
}

function isLikelyStructuredOcrValue(type: PiiType, text: string): boolean {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return false;

  switch (type) {
    case 'PERSON':
      return isLikelyOcrPerson(cleaned);
    case 'DATE_OF_BIRTH':
      return /\b(?:\d{1,2}[./-]\d{1,2}[./-](?:19|20)?\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})\b/u.test(cleaned);
    case 'ADDRESS':
      return /[A-Za-zÀ-ÖØ-öø-ÿ]/u.test(cleaned) && cleaned.length >= 4;
    case 'PHONE':
      return isLikelyOcrPhone(cleaned);
    case 'EMAIL':
      return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/u.test(cleaned);
    case 'INSURANCE_NUMBER':
      return /[A-Z0-9-]{6,}/iu.test(cleaned) && /\d/u.test(cleaned);
    case 'ID_NUMBER':
      return /[A-Z0-9-]{4,}/iu.test(cleaned) && /\d/u.test(cleaned);
    default:
      return false;
  }
}

function detectAdjacentLabelValueOcrFields(
  input: OcrDetectionInput,
  minLineConfidence: number,
): Detection[] {
  const detections: Detection[] = [];
  const lines = input.lines.filter((line) => (line.confidence ?? 100) >= minLineConfidence && line.text?.trim());

  for (let index = 0; index < lines.length; index += 1) {
    const labelLine = lines[index];
    const labelText = labelLine.text.trim();

    for (const rule of OCR_ADJACENT_LABEL_RULES) {
      if (!rule.labelPattern.test(labelText)) continue;

      const candidates = lines
        .filter((_, candidateIndex) => candidateIndex !== index)
        .map((candidate) => ({ candidate, score: getAdjacentValueLineScore(labelLine, candidate) }))
        .filter((entry): entry is { candidate: OcrLine; score: number } => entry.score !== null)
        .sort((a, b) => {
          if (a.score !== b.score) return a.score - b.score;
          return a.candidate.bbox.x0 - b.candidate.bbox.x0;
        });

      debugOcrLog(
        input.debug,
        `Page ${input.pageNumber} adjacent label matched`,
        {
          type: rule.type,
          label: labelText,
          bbox: labelLine.bbox,
          candidates: candidates.slice(0, 8).map(({ candidate, score }) => ({
            text: candidate.text.trim(),
            score,
            bbox: candidate.bbox,
            confidence: candidate.confidence,
          })),
        },
      );

      for (const { candidate } of candidates) {
        let value = candidate.text.trim().replace(/\s+/g, ' ');
        if (!value || value === labelText) continue;
        if (OCR_ADJACENT_LABEL_RULES.some((otherRule) => otherRule.labelPattern.test(value))) {
          debugOcrLog(input.debug, `Rejected OCR adjacent candidate for ${rule.type}: looks like another label`, value);
          continue;
        }
        if (rule.normalizeValue) value = rule.normalizeValue(value);
        if (!isLikelyStructuredOcrValue(rule.type, value)) {
          debugOcrLog(input.debug, `Rejected OCR adjacent candidate for ${rule.type}: failed value validation`, {
            label: labelText,
            raw: candidate.text.trim(),
            normalized: value,
          });
          continue;
        }

        debugOcrLog(input.debug, `Accepted OCR adjacent candidate for ${rule.type}`, {
          label: labelText,
          raw: candidate.text.trim(),
          normalized: value,
          bbox: candidate.bbox,
        });
        detections.push(createDetectionFromOcrLine(input, candidate, rule.type, value, rule.confidence, 'word-first'));
        break;
      }
    }
  }

  return detections;
}

function detectCvStyleOcrFields(
  input: OcrDetectionInput,
  minLineConfidence: number,
): Detection[] {
  const detections: Detection[] = [];
  const lines = input.lines.filter((line) => (line.confidence ?? 100) >= minLineConfidence && line.text?.trim());

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const lineText = line.text.trim();

    if (index < 3) {
      const nameMatch = /^([A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30}(?:\s+[A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30}){1,3})\b/u.exec(lineText);
      if (nameMatch) {
        const candidate = nameMatch[1];
        const nextLine = lines[index + 1]?.text?.trim();
        const hasFinancialContext = /(?:€|\$|£|CHF)|\d+[.,]\d{2}\s*(?:€|CHF)?/.test(lineText);
        const nextLooksLikeAddress = nextLine && (/\d/.test(nextLine) && /\b(str|strasse|straße|street|weg|gasse|via|rue|anschrift)\b/i.test(nextLine));
        if (!hasFinancialContext && nextLooksLikeAddress) {
          detections.push(createDetectionFromOcrLine(input, line, 'PERSON', candidate, 0.92));
        }
      }
    }

    const addressMatch = /\banschrift\b\s+([^\n]{4,80})/iu.exec(lineText);
    if (addressMatch) {
      detections.push(
        createDetectionFromOcrLine(
          input,
          line,
          'ADDRESS',
          normalizeOcrAddressValue(addressMatch[1]),
          0.9,
        ),
      );
    }

    const phoneMatch = /\bkontaktdaten\b\s+(\+?\d{8,15})\b/iu.exec(lineText);
    if (phoneMatch) {
      detections.push(createDetectionFromOcrLine(input, line, 'PHONE', phoneMatch[1], 0.92));
    }

    const emailMatch = /\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/u.exec(lineText);
    if (emailMatch) {
      detections.push(createDetectionFromOcrLine(input, line, 'EMAIL', emailMatch[1], 0.95));
    }

    const birthLineMatch =
      /\bgeburtsdatum(?:\s+und\s+-?ort)?\b\s+((?:[0-3]?\d[./-][01]?\d[./-](?:19|20)?\d{2}))(?:\s+in\s+([A-ZÀ-ÖØ-Ý][\p{L}'’-]+(?:[-\s][A-ZÀ-ÖØ-Ý][\p{L}'’-]+){0,3}))?/iu.exec(lineText);
    if (birthLineMatch) {
      detections.push(createDetectionFromOcrLine(input, line, 'DATE_OF_BIRTH', birthLineMatch[1], 0.95));
      if (birthLineMatch[2]) {
        detections.push(createDetectionFromOcrLine(input, line, 'ADDRESS', birthLineMatch[2], 0.9));
      }
    }
  }

  return detections;
}

export function detectPiiFromOcrLines(
  input: OcrDetectionInput,
  minLineConfidence = 55,
): Detection[] {
  const detections: Detection[] = [];

  for (const line of input.lines) {
    const lineText = line.text?.trim();
    if (!lineText) continue;
    if ((line.confidence ?? 100) < minLineConfidence) continue;

    for (const rule of OCR_LINE_RULES) {
      const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
      let match: RegExpExecArray | null = regex.exec(lineText);
      while (match) {
        const value = match[rule.valueGroup]?.trim();
        if (value) {
          const bbox =
            rule.type === 'PERSON'
              ? findValueWordBBoxInLine(line, value) ?? findValueTextBBoxInLine(line, value) ?? line.bbox
              : findValueTextBBoxInLine(line, value) ?? findValueWordBBoxInLine(line, value) ?? line.bbox;
          detections.push({
            id: nextId(),
            type: rule.type,
            text: value,
            page: input.pageNumber,
            bbox: createBBoxFromOcrBbox(
              bbox,
              input.pageWidth,
              input.pageHeight,
              input.canvasWidth,
              input.canvasHeight,
            ),
            confidence: rule.confidence,
            source: 'ocr',
          });
        }
        match = regex.exec(lineText);
      }
    }
  }

  detections.push(...detectAdjacentLabelValueOcrFields(input, minLineConfidence));
  detections.push(...detectCvStyleOcrFields(input, minLineConfidence));

  debugOcrLog(
    input.debug,
    `Page ${input.pageNumber} OCR line detections`,
    detections.map((detection) => ({
      type: detection.type,
      text: detection.text,
      confidence: detection.confidence,
      bbox: detection.bbox,
    })),
  );

  return filterOcrDetections(detections);
}

function dedupeOcrDetections(detections: Detection[]): Detection[] {
  const byKey = new Map<string, Detection>();

  for (const detection of detections) {
    const normalizedText = detection.text.toLowerCase().trim();
    const coarsePosition =
      detection.type === 'EMAIL' || detection.type === 'PHONE'
        ? 'global'
        : `${Math.round(detection.bbox.x / 24)}|${Math.round(detection.bbox.y / 24)}`;
    const key =
      detection.type === 'ADDRESS'
        ? `${detection.page}|${detection.type}|${coarsePosition}`
        : `${detection.page}|${detection.type}|${normalizedText}|${coarsePosition}`;
    const existing = byKey.get(key);
    if (!existing || isPreferredOcrDetection(detection, existing)) {
      byKey.set(key, detection);
    }
  }

  return Array.from(byKey.values());
}

function isPreferredOcrDetection(candidate: Detection, existing: Detection): boolean {
  if (candidate.type === 'ADDRESS' && existing.type === 'ADDRESS') {
    const candidateNoise = (candidate.text.match(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9\s.-]/g) ?? []).length;
    const existingNoise = (existing.text.match(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9\s.-]/g) ?? []).length;
    if (candidateNoise !== existingNoise) return candidateNoise < existingNoise;
    if (candidate.text.length !== existing.text.length) return candidate.text.length < existing.text.length;
  }
  return candidate.confidence > existing.confidence;
}

function isLikelyOcrPhone(text: string): boolean {
  const cleaned = text.trim();
  const digits = cleaned.replace(/[^\d]/g, '');
  if (digits.length < 8 || digits.length > 15) return false;
  // Allow compact numbers: 00 (international) or 0 + 10–15 digits (German mobile/landline)
  if (/^\d+$/.test(cleaned)) {
    return cleaned.startsWith('00') || (cleaned.startsWith('0') && digits.length >= 10);
  }
  const separators = (cleaned.match(/[\s()./-]/g) ?? []).length;
  return cleaned.startsWith('+') || separators >= 2;
}

/** Education transcripts / form headers – not document labels, small edge-case list. */
const OCR_NON_NAME_HINTS = [
  'uv',
  'module',
  'moyenne',
  'pourcentage',
  'credit',
  'annee',
  'niveau',
  'anschrift',
  'kontaktdaten',
  'releve',
  'notes',
  'institute',
  'technology',
  'hospital',
  'invoice',
  'department',
  'provider',
  'summary',
  'option',
  'filiere',
  'cycle',
  'bachelor',
  'engineering',
] as const;

function isLikelyOcrPerson(text: string): boolean {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned || /\d/.test(cleaned)) return false;
  const lowered = cleaned.toLowerCase();
  if (OCR_NON_NAME_HINTS.some((hint) => lowered.includes(hint))) return false;
  const parts = cleaned.split(' ');
  if (parts.length < 1 || parts.length > 4) return false;
  return parts.every((part) => /^[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’.()-]{1,30}$/u.test(part));
}

function filterOcrDetections(detections: Detection[]): Detection[] {
  return detections.filter((detection) => {
    if (detection.type === 'PHONE') return isLikelyOcrPhone(detection.text);
    if (detection.type === 'PERSON') return isLikelyOcrPerson(detection.text);
    return true;
  });
}

const IMAGE_OPS = new Set([82, 85, 86]);
const TEXT_COVERAGE_THRESHOLD = 0.05;

async function pageNeedsOcr(
  pdfPage: { getOperatorList: () => Promise<{ fnArray: number[] }> },
  extractedPage: { text: string; width: number; height: number; items: { width: number; height: number }[] },
): Promise<boolean> {
  if (extractedPage.text.trim().length === 0) return true;

  // Detect garbled text: if most "words" are very short (1-2 chars),
  // the text layer is likely decorative/icon glyphs, not real content.
  const words = extractedPage.text.split(/\s+/).filter(Boolean);
  const realWords = words.filter(w => w.length >= 3);
  if (words.length > 5 && realWords.length / words.length < 0.4) {
    ocrLog(`[OCR] Page has garbled text (${realWords.length}/${words.length} real words) — routing to OCR`);
    return true;
  }

  const ops = await pdfPage.getOperatorList();
  const hasImages = ops.fnArray.some((op: number) => IMAGE_OPS.has(op));
  if (!hasImages) return extractedPage.text.length < 120;

  const pageArea = extractedPage.width * extractedPage.height;
  if (pageArea <= 0) return true;
  let textArea = 0;
  for (const item of extractedPage.items) {
    textArea += item.width * item.height;
  }
  return textArea / pageArea < TEXT_COVERAGE_THRESHOLD;
}

export async function detectOcrDetections(
  pdf: ExtractedPdf,
  options: OcrOptions = {},
): Promise<Detection[]> {
  if (typeof document === 'undefined') {
    ocrWarn('[OCR] Skipping: no DOM (Node.js environment)');
    return [];
  }

  ocrLog('[OCR] Starting OCR detection pipeline...');
  const language = options.language ?? 'eng+deu+fra+ita+spa';
  const minWordConfidence = options.minWordConfidence ?? 70;
  const minLineConfidence = options.minLineConfidence ?? 55;
  const detections: Detection[] = [];

   const doc = await getDocument({
     data: Uint8Array.from(pdf.bytes),
   }).promise;

  ocrLog(`[OCR] PDF loaded: ${doc.numPages} page(s)`);

  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const existing = pdf.pages[pageNumber - 1];
    if (!existing) continue;

    try {
      const page = await doc.getPage(pageNumber);
      const needsOcr = await pageNeedsOcr(page, existing);
      ocrLog(`[OCR] Page ${pageNumber}: needsOcr=${needsOcr}, textLen=${existing.text.trim().length}, items=${existing.items.length}`);
      if (!needsOcr) continue;

      // Scale 3 (≈216dpi) for better OCR accuracy on designed documents
      const viewport = page.getViewport({ scale: 3 });

      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        ocrWarn(`[OCR] Page ${pageNumber}: could not get 2D context`);
        continue;
      }

      await page.render({ canvas, viewport, canvasContext: ctx }).promise;

      ocrLog(`[OCR] Page ${pageNumber}: rendered to canvas ${canvas.width}x${canvas.height}`);

      ocrLog(`[OCR] Page ${pageNumber}: running Tesseract (${language})...`);

      if (!ocrWorker) {
        ocrWorker = await createWorker(language, 1, {
          langPath: OCR_LANG_PATH,
          gzip: false,
          logger: (m: { status: string; progress: number }) => {
            ocrLog(`[OCR] Tesseract: ${m.status} ${Math.round((m.progress ?? 0) * 100)}%`);
          },
        });
      }

      const result = await ocrWorker.recognize(canvas, {}, { blocks: true, text: true, layoutBlocks: false, hocr: false, tsv: false });

      const blocks = result.data?.blocks ?? [];
      const words: OcrWord[] = [];
      const lines: OcrLine[] = [];
      for (const block of blocks) {
        for (const para of block.paragraphs ?? []) {
          for (const line of para.lines ?? []) {
            lines.push({
              text: line.text,
              confidence: line.confidence,
              bbox: line.bbox,
              words: line.words?.map((w: { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }) => ({
                text: w.text,
                confidence: w.confidence,
                bbox: w.bbox,
              })) ?? [],
            });
            for (const w of line.words ?? []) {
              words.push({
                text: w.text,
                confidence: w.confidence,
                bbox: w.bbox,
              });
            }
          }
        }
      }
      // Clean OCR noise: decorative characters that Tesseract reads from CV/design borders
      const NOISE_RE = /[|~•·■□▪▫●○◆◇★☆►▸▹→←↑↓]/g;
      for (const line of lines) {
        line.text = (line.text ?? '').replace(NOISE_RE, '').replace(/\s+/g, ' ').trim();
        if (line.words) {
          for (const w of line.words) {
            w.text = (w.text ?? '').replace(NOISE_RE, '').trim();
          }
          line.words = line.words.filter((w: { text: string }) => w.text.length > 0);
        }
      }

      ocrLog(`[OCR] Page ${pageNumber}: Tesseract found ${words.length} words, ${lines.length} lines`);
      if (lines.length > 0) {
        ocrLog(`[OCR] First 3 lines:`, lines.slice(0, 3).map((l: OcrLine) => l.text));
      }
      existing.ocrText = lines
        .map((line) => line.text?.trim() ?? '')
        .filter(Boolean)
        .join('\n');

      // Save OCR word positions so NER detections on OCR text can get bboxes
      existing.ocrWords = words
        .filter((w: OcrWord) => w.text && w.text.trim().length > 0 && w.bbox)
        .map((w: OcrWord) => ({
          text: (w.text ?? '').replace(NOISE_RE, '').trim(),
          bbox: createBBoxFromOcrBbox(w.bbox, existing.width, existing.height, canvas.width, canvas.height),
        }))
        .filter((w: { text: string }) => w.text.length > 0);

      // Also clean individual word texts
      for (const word of words) {
        word.text = (word.text ?? '').replace(NOISE_RE, '').trim();
      }

      for (const word of words) {
        if (!word.text?.trim()) continue;
        if ((word.confidence ?? 0) < minWordConfidence) continue;

        const type = classifyWord(word.text);
        if (!type) continue;

        const bbox = createBBoxFromOcrBbox(
          word.bbox,
          existing.width,
          existing.height,
          canvas.width,
          canvas.height,
        );

        detections.push({
          id: nextId(),
          type,
          text: word.text,
          page: pageNumber,
          bbox,
          confidence: Math.min((word.confidence ?? 0) / 100, 1),
          source: 'ocr',
        });
      }

      detections.push(
        ...detectPiiFromOcrLines(
          {
            pageNumber,
            pageWidth: existing.width,
            pageHeight: existing.height,
            canvasWidth: canvas.width,
            canvasHeight: canvas.height,
            lines,
            debug: true,
          },
          minLineConfidence,
        ),
      );
    } catch (pageErr) {
      ocrWarn(`[OCR] Page ${pageNumber} failed:`, pageErr);
    }
  }

  if (ocrWorker) {
    try { await ocrWorker.terminate(); } catch { /* ignore */ }
    ocrWorker = null;
  }

  const filtered = filterOcrDetections(detections);
  ocrLog(`[OCR] Pipeline complete: ${detections.length} raw detections, ${filtered.length} after OCR filters`);
  return dedupeOcrDetections(filtered);
}
