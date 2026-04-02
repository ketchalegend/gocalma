export const PII_TYPES = [
  'PERSON',
  'ADDRESS',
  'EMAIL',
  'PHONE',
  'IBAN',
  'ID_NUMBER',
  'DATE_OF_BIRTH',
  'INSURANCE_NUMBER',
  'PATIENT_ID',
  'AVS_NUMBER',
  'CREDIT_CARD',
  'IP_ADDRESS',
  'FRENCH_NIR',
  'ITALIAN_CF',
  'SPANISH_DNI',
  'DUTCH_BSN',
  'UK_NINO',
  'UK_NHS',
  'GERMAN_STEUER_ID',
  'BELGIAN_NN',
  'PORTUGUESE_NIF',
  'AUSTRIAN_SVNR',
  'US_SSN',
  'US_PASSPORT',
  'UK_PASSPORT',
  'AWS_ACCESS_KEY',
  'API_KEY',
  'PRIVATE_KEY',
  'FACE',
  'SIGNATURE',
] as const;

export type PiiType = (typeof PII_TYPES)[number];

export type DetectionSource = 'regex' | 'ner' | 'ocr' | 'context' | 'visual';

export type RedactionMode = 'redact' | 'mask' | 'hash' | 'highlight' | 'synthesize';

export type RiskSeverity = 'clean' | 'low' | 'medium' | 'high' | 'critical';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Detection {
  id: string;
  type: PiiType;
  text: string;
  page: number;
  bbox: BoundingBox;
  segments?: BoundingBox[];
  start?: number;
  end?: number;
  confidence: number;
  source: DetectionSource;
  explain?: string;
}

export interface GroundTruthEntity {
  id: string;
  docId: string;
  page: number;
  type: PiiType;
  text: string;
  bbox?: BoundingBox;
  start?: number;
  end?: number;
  source: 'text' | 'ocr';
  notes?: string;
}

export interface GroundTruthDocument {
  schemaVersion: '1.0.0';
  docId: string;
  fileName: string;
  generatedAt: string;
  entities: GroundTruthEntity[];
}

export interface TokenMappingEntry {
  token: string;
  original: string;
  type: PiiType;
  page: number;
  start?: number;
  end?: number;
}

export interface KeyFilePayload {
  version: '1.0.0' | '1.1.0' | '1.2.0';
  algorithm: 'AES-GCM';
  iv: string;
  ciphertext: string;
  keyMaterial: string;
  docHash: string;
  redactedDocHash?: string;
  originalPdfIv?: string;
  originalPdfCiphertext?: string;
  originalFileName?: string;
  passwordProtected?: boolean;
  salt?: string;
  createdAt: string;
}

export interface AuditTrail {
  timestamp: string;
  documentHashPrefix: string;
  pageCount: number;
  detectionsByType: Partial<Record<PiiType, number>>;
  riskScore: number;
  severity: RiskSeverity;
  redactionMode: RedactionMode;
  passwordProtected: boolean;
  pagesFlattened: boolean;
  gocalmaVersion: string;
}

export interface PrivacyScore {
  score: number;
  level: RiskSeverity;
  breakdown: {
    byType: Partial<Record<PiiType, number>>;
    byConfidence: { high: number; medium: number; low: number };
  };
}

export interface RedactionProfile {
  id: string;
  name: string;
  description: string;
  enabledTypes: PiiType[];
  defaultMode: RedactionMode;
  perTypeMode?: Partial<Record<PiiType, RedactionMode>>;
}

export interface RedactionOptions {
  mode: RedactionMode;
  perTypeMode?: Partial<Record<PiiType, RedactionMode>>;
  password?: string;
  flattenPages?: boolean;
}

export interface DenyListEntry {
  term: string;
  type?: PiiType;
}

export interface RedactionResult {
  redactedPdfBlob: Blob;
  encryptedKeyBlob: Blob;
  auditTrailBlob: Blob;
  approvedDetections: Detection[];
  metricsSnapshot: {
    detectionCount: number;
    approvedCount: number;
  };
  redactedTextByPage: string[];
}

export interface PageTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageCharSpan {
  start: number;
  end: number;
  item: PageTextItem;
}

export interface OcrWordPosition {
  text: string;
  bbox: BoundingBox;
}

export interface ExtractedPage {
  page: number;
  width: number;
  height: number;
  text: string;
  ocrText?: string;
  ocrWords?: OcrWordPosition[];
  items: PageTextItem[];
  spans: PageCharSpan[];
}

export interface ExtractedPdf {
  fileName: string;
  bytes: Uint8Array;
  pages: ExtractedPage[];
}
