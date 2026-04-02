import { env, pipeline } from '@xenova/transformers';
import type { Detection, DetectionSource, ExtractedPdf, ExtractedPage, PiiType, DenyListEntry } from '../../types/domain';
import { REGEX_PATTERNS } from './patterns';
import type { RegexPattern } from './patterns';
import { safeExec } from './safe-regex';
import { adjustConfidence, computeDomainBoosts } from './context-rules';
import { applyContextScoring } from './context-scoring';
import { fuzzyMatch } from './fuzzy-match';
import { getPreferredExecutionProviders } from '../detection/webgpu';

interface NERToken {
  entity: string;
  entity_group?: string;
  score: number;
  start: number;
  end: number;
  word: string;
}

interface LocalNerEntity {
  label?: string;
  text?: string;
  start?: number | null;
  end?: number | null;
  score?: number;
}

interface LocalNerResponse {
  ok: boolean;
  entities?: LocalNerEntity[];
  error?: string;
}

interface ContextRule {
  type: PiiType;
  pattern: RegExp;
  valueGroup: number;
}

interface LayoutLabelRule {
  type: PiiType;
  labels: string[];
}

interface AddressSectionLabel {
  kind: 'recipient' | 'business';
  labels: string[];
}

interface LineRange {
  text: string;
  start: number;
  end: number;
}

interface DeclarationTableResult {
  detections: Detection[];
  consumedLineStarts: Set<number>;
}

const REQUIRED_LOCAL_NER_ASSETS = ['config.json', 'tokenizer.json', 'tokenizer_config.json'] as const;
const ADDRESS_SECTION_LABELS: AddressSectionLabel[] = [
  { kind: 'recipient', labels: ['rechnungsadresse', 'lieferadresse', 'billingaddress', 'shippingaddress', 'deliveryaddress'] },
  { kind: 'business', labels: ['verkauftdurch', 'soldby', 'halter', 'standort', 'location'] },
];
const BUSINESS_CONTEXT_HINTS = [
  'verkauft durch',
  'sold by',
  'in kooperation mit',
  'shop apotheke',
  'registrierte adresse',
  'registered address',
  'impressum',
  'weber e. k.',
  'standort',
  'location',
  'mietbeginn',
  'pickup location',
  'erwartete rückgabe',
  'erwartete rueckgabe',
  'return location',
  'halter',
  'owner',
  'enterprise autovermietung',
  'enterprise rent-a-car',
  'adac',
  'coverage',
  'tankgebühr',
  'tankgebuehr',
  'ladgebühr',
  'ladgebuehr',
  'kraftstoff',
  'mehrwertsteuer',
  'steuern und gebühren',
  'steuern und gebuehren',
  'geschätzte gesamtgebühren',
  'geschaetzte gesamtgebuehren',
  'autorisieren',
  'tagespreis',
  'stundenpreis',
  'auslandsaufenthalt',
  'voraussichtliche mietkosten',
  'kostenübersicht',
  'kostenuebersicht',
  'fahrzeug',
  'kennzeichen',
] as const;
const NON_PII_PERSON_TOKENS = new Set([
  'absicherungen',
  'abgelehnte',
  'rechnungsnummer',
  'kundennummer',
  'kontonummer',
  'bestellnummer',
  'auftragsnummer',
  'mandatsreferenz',
  'vertragsnummer',
  'anhang',
  'anspruch',
  'charges',
  'claim',
  'clinical',
  'consultation',
  'coverage',
  'department',
  'details',
  'diagnosis',
  'due',
  'emergency',
  'ergaenzungen',
  'ergänzungen',
  'erwartete',
  'fahrer',
  'fahrzeug',
  'folgendes',
  'fuer',
  'für',
  'gebuehr',
  'gebühr',
  'gewuenschte',
  'gewünschte',
  'hilfe',
  'insurance',
  'itemized',
  'kennzeichen',
  'km',
  'kosten',
  'kostenlos',
  'kraftstoff',
  'line',
  'lokale',
  'mietkosten',
  'moegliche',
  'mögliche',
  'notes',
  'ohne',
  'optionale',
  'outpatient',
  'payment',
  'pannenhilfe',
  'personal',
  'rechnungsstellung',
  'registrierte',
  'selbstbeteiligung',
  'satz',
  'section',
  'service',
  'shop',
  'statement',
  'subtotal',
  'summary',
  'synthetic',
  'total',
  'und',
  'versicherung',
  'visit',
  'voraussichtliche',
  'zeit',
  'zusatzkosten',
]);
const AGGRESSIVE_LINE_LABEL_HINTS =
  /\b(?:vorname|familienname|nachname|name|empf[aä]nger|mieter|adresse|telefon|phone|e-?mail|iban|kontoinhaber|patient(?:en)?-?id|versicherung(?:snummer)?|ahv|avs)\b/i;
const AGGRESSIVE_LINE_SALUTATION_HINTS =
  /\b(?:frau\/herr|frau|herr|mr\.?|mrs\.?|ms\.?|monsieur|madame|señor(?:a)?|signor(?:a)?|sehr geehrte(?:r)?)/i;
const BUSINESS_ENTITY_HINTS = /\b(apotheke|enterprise|hospital|shop|gmbh|mbh|kg|ag|bv|co\.?kg|deutschland)\b/i;

function normalizeBaseUrl(baseUrl: string | undefined): string {
  if (!baseUrl || baseUrl === '.') return '/';
  const withLeadingSlash = baseUrl.startsWith('/') ? baseUrl : `/${baseUrl}`;
  return withLeadingSlash.endsWith('/') ? withLeadingSlash : `${withLeadingSlash}/`;
}

function getLocalModelBasePath(): string {
  const baseUrl = normalizeBaseUrl(import.meta.env.BASE_URL);
  if (typeof window === 'undefined' || !window.location?.origin) {
    return `${baseUrl}models/`;
  }
  return new URL(`.${baseUrl}models/`, window.location.origin).toString();
}

async function clearTransformersBrowserCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete('transformers-cache');
  } catch {
    // Ignore cache API failures and continue with direct fetches.
  }
}

async function assertLocalModelAssetsAvailable(modelId: string): Promise<void> {
  const basePath = getLocalModelBasePath();

  for (const file of REQUIRED_LOCAL_NER_ASSETS) {
    const assetUrl = new URL(`${modelId}/${file}`, basePath).toString();
    const response = await fetch(assetUrl, { cache: 'no-store' });

    if (!response.ok) {
      throw new Error(`Missing local model asset: ${assetUrl} (HTTP ${response.status})`);
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      throw new Error(`Invalid local model asset response at ${assetUrl} (received HTML instead of JSON)`);
    }
  }
}

const NON_PII_FINANCIAL_LINE_HINTS = [
  'rechnungs-nr',
  'rechnungsnr',
  'rechnungsdatum',
  'leistungsdatum',
  'fälligkeitsdatum',
  'position',
  'anzahl',
  'preis',
  'rabatt',
  'steuer',
  'gesamt',
  'nettobetrag',
  'rechnungsbetrag',
  'subtotal',
  'total due',
  'invoice no',
  'invoice date',
  'amount',
];

export interface DetectionOptions {
  minConfidence?: number;
  useRegex?: boolean;
  useNER?: boolean;
  requireNER?: boolean;
  aggressiveLineMode?: boolean;
  nerModel?: 'multilingual-hrl';
  useLocalNerService?: boolean;
  allowList?: string[];
  denyList?: DenyListEntry[];
}

let detectorId = 0;

function shouldDebugDetector(): boolean {
  return typeof window !== 'undefined' && !!import.meta.env.DEV;
}

function debugDetectorLog(message: string, payload?: unknown): void {
  if (!shouldDebugDetector()) return;
  if (payload === undefined) {
    console.log(`[PII] ${message}`);
    return;
  }
  console.log(`[PII] ${message}`, payload);
}

/** Common words the NER model tags as ORG but aren't PII */
const NON_PII_NER_ORG_WORDS = new Set([
  'university', 'college', 'school', 'institute', 'academy', 'faculty',
  'department', 'applied', 'sciences', 'engineering', 'technology', 'medicine',
  'management', 'business', 'commerce', 'education', 'research', 'studies',
  'bachelor', 'master', 'diploma', 'certificate', 'degree',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december',
  'english', 'french', 'german', 'spanish', 'italian', 'portuguese',
  'european', 'international', 'national', 'regional', 'local',
  'customer', 'service', 'representative', 'manager', 'director', 'assistant',
  'professional', 'experience', 'skills', 'summary', 'objective', 'references',
  'microsoft', 'office', 'google', 'apple', 'amazon', 'facebook', 'meta',
  'insurance', 'head', 'retail', 'marketing', 'sales', 'finance', 'operations',
  'lan', 'wifi', 'software', 'hardware', 'database', 'network',
  'lighthouse', 'pukeko', 'affiliate', 'program', 'strategies',
]);

function nextDetectionId() {
  detectorId += 1;
  return `det-${detectorId.toString().padStart(4, '0')}`;
}

function normalizeType(rawType: string): PiiType | null {
  const map: Record<string, PiiType> = {
    PER: 'PERSON',
    PERSON: 'PERSON',
    LOC: 'ADDRESS',
    LOCATION: 'ADDRESS',
    ORG: 'ID_NUMBER',
  };
  return map[rawType] ?? null;
}

function normalizeLocalLabel(rawLabel: string): PiiType | null {
  const normalized = rawLabel.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const map: Record<string, PiiType> = {
    person: 'PERSON',
    name: 'PERSON',
    full_name: 'PERSON',
    first_name: 'PERSON',
    last_name: 'PERSON',
    surname: 'PERSON',
    address: 'ADDRESS',
    street_address: 'ADDRESS',
    location: 'ADDRESS',
    city: 'ADDRESS',
    email: 'EMAIL',
    email_address: 'EMAIL',
    phone: 'PHONE',
    phone_number: 'PHONE',
    mobile_phone: 'PHONE',
    iban: 'IBAN',
    bank_account: 'IBAN',
    id_number: 'ID_NUMBER',
    national_id: 'ID_NUMBER',
    passport: 'ID_NUMBER',
    passport_number: 'ID_NUMBER',
    ssn: 'ID_NUMBER',
    date_of_birth: 'DATE_OF_BIRTH',
    dob: 'DATE_OF_BIRTH',
    insurance_number: 'INSURANCE_NUMBER',
    policy_number: 'INSURANCE_NUMBER',
    patient_id: 'PATIENT_ID',
    avs_number: 'AVS_NUMBER',
    ahv_number: 'AVS_NUMBER',
    avs: 'AVS_NUMBER',
    ahv: 'AVS_NUMBER',
  };
  return map[normalized] ?? null;
}

const CONTEXT_RULES: ContextRule[] = [
  {
    type: 'PERSON',
    pattern:
      /\b(?:i,\s*the undersigned|the undersigned|io,\s*il sottoscritto|ich,\s+der(?:\/die)?\s+unterzeichnete(?:r)?|je,\s*soussign[ée])\b\s*[:,-]?\s*([A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30}(?:\s+[A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30}){1,4})/giu,
    valueGroup: 1,
  },
  {
    type: 'DATE_OF_BIRTH',
    pattern:
      /\b(geburtsdatum|date of birth|dob|fecha de nacimiento|date de naissance|data di nascita)\b\s*[:-]?\s*((?:[0-3]?\d[./-][01]?\d[./-](?:19|20)?\d{2})|(?:(?:19|20)\d{2}-\d{2}-\d{2}))/giu,
    valueGroup: 2,
  },
  {
    type: 'DATE_OF_BIRTH',
    pattern:
      /\b(?:born in|born at|nato a|nata a|né(?:e)? à|nacido en|nata en)\b[^\n]{0,120}?\bon\b\s*((?:[0-3]?\d[./-][01]?\d[./-](?:19|20)?\d{2})|(?:(?:19|20)\d{2}-\d{2}-\d{2}))/giu,
    valueGroup: 1,
  },
  {
    type: 'PERSON',
    pattern: /\b(vorname(?:n)?|first name|nombre|pr[eé]nom|nome)\b\s*[:-]?\s*([A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30})/giu,
    valueGroup: 2,
  },
  {
    type: 'PERSON',
    pattern:
      /\b(name|patient|recipient|insured person|mieter|tenant|nombre(?: completo)?|nom(?: complet)?|nome(?: completo)?)\b\s*[:-]?\s*((?!(?:name|address|adresse|date|datum|phone|telefon|email|e-mail|iban|ahv|avs|no|nr|insurance|provider|coverage|claim)\b)[A-ZÀ-ÖØ-Ý][\p{L}’’-]{1,30}(?:[ \t]+(?!(?:name|address|adresse|date|datum|phone|telefon|email|e-mail|iban|ahv|avs|no|nr|insurance|provider|coverage|claim)\b)[A-ZÀ-ÖØ-Ý][\p{L}’’-]{1,30}){1,2})/giu,
    valueGroup: 2,
  },
  {
    type: 'PERSON',
    pattern:
      /\b(empf[aä]nger|recipient|kontoinhaber|account holder|titulaire du compte|intestatario)\b\s*[:-]?\s*((?:(?:dr|mr|mrs|ms|prof|frau|herr|monsieur|madame|señor(?:a)?|signor(?:a)?)\.?\s+)?(?!(?:name|address|adresse|date|datum|phone|telefon|tel|email|e-mail|iban|ahv|avs|no|nr|numéro|numero)\b)[A-ZÀ-ÖØ-Ý][\p{L}’’-]{1,30}(?:\s*,?\s*(?!(?:name|address|adresse|date|datum|phone|telefon|tel|email|e-mail|iban|ahv|avs|no|nr|numéro|numero)\b)[A-ZÀ-ÖØ-Ý][\p{L}’’-]{1,30}){1,4})/giu,
    valueGroup: 2,
  },
  {
    type: 'PERSON',
    pattern:
      /\b(familienname|nachname|surname|last name|geburtsname|apellido(?:s)?|nom de famille|cognome)\b\s*[:-]?\s*([A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30}(?:\s+[A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30})?)(?=\s+(?:geburtsort|place of birth|lugar de nacimiento|lieu de naissance|luogo di nascita|date|dob|geburtsdatum|fecha de nacimiento|date de naissance|data di nascita|patient|ahv|avs|telefon|phone|tel[eé]fono|t[eé]l[eé]phone|telefono|e-?mail|correo|courriel|iban)\b|$)/giu,
    valueGroup: 2,
  },
  {
    type: 'PERSON',
    pattern:
      /\b(?:frau\/herr|frau|herr|mr\.?|mrs\.?|ms\.?|monsieur|madame|señor(?:a)?|signor(?:a)?)\b\s+([A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30}(?:\s+[A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,30}){0,2})/giu,
    valueGroup: 1,
  },
  {
    type: 'ADDRESS',
    pattern:
      /\b(geburtsort|place of birth|lugar de nacimiento|lieu de naissance|luogo di nascita)\b\s*[:-]?\s*([A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,40}(?:\s+[A-ZÀ-ÖØ-Ý][\p{L}'’-]{1,40})?)/giu,
    valueGroup: 2,
  },
  {
    type: 'ADDRESS',
    pattern:
      /\b(address|adresse|direcci[oó]n|indirizzo)\b\s*[:-]?\s*((?:(?!\b(?:claim|policy|insurance|phone|tel|fax|email|patient|national|coverage|insured)\b)[^\n]){6,120})/giu,
    valueGroup: 2,
  },
  {
    type: 'ADDRESS',
    pattern:
      /\b(?:resident in|residing at|residente in|residente en|wohnhaft in|domiciled at)\b\s*[:-]?\s*([^\n]{6,120})/giu,
    valueGroup: 1,
  },
  {
    type: 'ID_NUMBER',
    pattern:
      /\b(?:tax code|fiscal code|codice fiscale|tax id|tax identification number)\b\s*[:#-]?\s*([A-Z0-9]{8,20})/giu,
    valueGroup: 1,
  },
  {
    type: 'ID_NUMBER',
    pattern:
      /\b(?:unique national identifier|national identifier|anpr id|national id|id card no\.?|identity card no\.?|identity card number|identity no\.?)(?:\s*\([^)]*\))?\s*[:#-]?\s*([A-Z0-9]{6,20})/giu,
    valueGroup: 1,
  },
  {
    type: 'ID_NUMBER',
    pattern:
      /\b(?:document id|doc(?:ument)?\s*id)\b\s*[:#-]?\s*([A-Z]{2,10}-\d{4}-\d{2}-\d{4,})/giu,
    valueGroup: 1,
  },
  {
    type: 'EMAIL',
    pattern:
      /\b(e-?mail|correo(?: electr[oó]nico)?|courriel|posta elettronica)\b\s*[:-]?\s*([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/giu,
    valueGroup: 2,
  },
  {
    type: 'PHONE',
    pattern:
      /\b(telefon|phone|tel\.?|tel[eé]fono|t[eé]l[eé]phone|telefono|contact|hotline|fax)\b\s*[:-]?\s*(\+?\d[\d\s()./-]{7,}\d)/giu,
    valueGroup: 2,
  },
  {
    type: 'IBAN',
    pattern: /\b(iban)\b\s*[:-]?\s*([A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30})/giu,
    valueGroup: 2,
  },
  {
    type: 'PATIENT_ID',
    pattern: /\b(patient(?:en)?-?id|patient id|id (?:del )?paciente|id patient)\b\s*[:-]?\s*([A-Z]{2,6}-?\d{4,12})/giu,
    valueGroup: 2,
  },
  {
    type: 'AVS_NUMBER',
    pattern:
      /\b(ahv|avs)\b(?:\s*(?:no\.?|nr\.?|number|nummer|num[eé]ro))?\s*[:-]?\s*(756[.\s]\d{4}[.\s]\d{4}[.\s]\d{2})/giu,
    valueGroup: 2,
  },
  {
    type: 'INSURANCE_NUMBER',
    pattern:
      /\b(versicherung(?:snummer)?|insurance number|policy no\.?|n[uú]mero de seguro|num[eé]ro d[' ]assurance|numero di assicurazione)\b\s*[:-]?\s*([A-Z]{1,4}-[A-Z]{2}-\d{3}-\d{3}-\d{3}|[A-Z]{1,4}-?\d{6,})/giu,
    valueGroup: 2,
  },
  // German SV-Nummer (Sozialversicherungsnummer): 12 chars, e.g. "11281194K094"
  {
    type: 'ID_NUMBER',
    pattern: /\b(sv-?nummer|sozialversicherungsnummer|social security number)\b\s*[:-]?\s*(\d{2}\s?\d{6}\s?[A-Z]\s?\d{3})/giu,
    valueGroup: 2,
  },
  // German Steuer-ID (11-digit tax identification number)
  {
    type: 'ID_NUMBER',
    pattern: /\b(steuer-?id|steueridentifikationsnummer|steuerliche identifikationsnummer|tax id|tin)\b\s*[:-]?\s*(\d{10,11})/giu,
    valueGroup: 2,
  },
  // German Personal-Nr. / Personalnummer (employee number)
  {
    type: 'ID_NUMBER',
    pattern: /\b(personal-?nr\.?|personalnummer|employee id|mitarbeiternummer)\b\s*[:-]?\s*(\d{3,10})/giu,
    valueGroup: 2,
  },
  // German Kundennummer (customer number)
  {
    type: 'ID_NUMBER',
    pattern: /\b(kundennummer|kunden-?nr\.?|customer(?:\s*-?\s*(?:no|nr|number)))\b\s*[:-]?\s*(\d{4,15})/giu,
    valueGroup: 2,
  },
  // Bank/Konto + IBAN pattern (German payslips: "Bank Deutsche Bank ... Konto DE56 2007...")
  {
    type: 'IBAN',
    pattern: /\b(konto|bank\s*konto|kontoverbindung|bankverbindung)\b\s*[:-]?\s*([A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30})/giu,
    valueGroup: 2,
  },
  // Krankenkasse (health insurance provider name)
  {
    type: 'INSURANCE_NUMBER',
    pattern: /\b(krankenkasse|krankenversicherung|health insurance)\b\s*[:-]?\s*([A-ZÀ-ÖØ-Ý][\p{L}\s/.&-]{4,60}?)(?=\s+(?:die|kk|beitrag|\d)|\s*$)/giu,
    valueGroup: 2,
  },
];

const LAYOUT_LABEL_RULES: LayoutLabelRule[] = [
  { type: 'DATE_OF_BIRTH', labels: ['geburtsdatum', 'dateofbirth', 'dob', 'fechadenacimiento', 'datedenaissance', 'datadinascita'] },
  { type: 'PERSON', labels: ['vorname', 'vornamen', 'firstname', 'nombre', 'prenom', 'nome'] },
  { type: 'PERSON', labels: ['familienname', 'nachname', 'surname', 'lastname', 'geburtsname', 'apellido', 'apellidos', 'nomdefamille', 'cognome'] },
  { type: 'PERSON', labels: ['empfanger', 'empfaenger', 'recipient', 'kontoinhaber', 'accountholder', 'titulaireducompte', 'intestatario', 'mieter', 'tenant'] },
  { type: 'ADDRESS', labels: ['geburtsort', 'placeofbirth', 'lugardenacimiento', 'lieudenaissance', 'luogodinascita', 'address', 'adresse', 'billingaddress', 'shippingaddress', 'deliveryaddress', 'rechnungsadresse', 'lieferadresse'] },
  { type: 'PHONE', labels: ['telefon', 'phone', 'tel', 'telefono', 'telephone', 'hotline', 'fax'] },
  { type: 'EMAIL', labels: ['email', 'correo', 'correoelectronico', 'courriel', 'postaelettronica'] },
  { type: 'IBAN', labels: ['iban', 'konto', 'kontoverbindung', 'bankverbindung'] },
  { type: 'PATIENT_ID', labels: ['patientid', 'patientenid', 'idpaciente'] },
  { type: 'AVS_NUMBER', labels: ['ahv', 'avs', 'ahvno', 'avsno', 'ahvnummer', 'avsnummer'] },
  { type: 'INSURANCE_NUMBER', labels: ['insurancenumber', 'policyno', 'versicherungsnummer', 'policennummer', 'numerodeseguro', 'numerodassurance', 'numerodassicurazione'] },
  // German payroll-specific labels
  { type: 'ID_NUMBER', labels: ['svnummer', 'sozialversicherungsnummer', 'socialsecuritynumber', 'rentenversicherungsnummer'] },
  { type: 'ID_NUMBER', labels: ['steuerid', 'steueridentifikationsnummer', 'taxid', 'tin'] },
  { type: 'ID_NUMBER', labels: ['personalnr', 'personalnummer', 'employeeid', 'mitarbeiternummer', 'persnr'] },
  { type: 'ID_NUMBER', labels: ['kundennummer', 'kundennr', 'customernumber', 'customerid'] },
  { type: 'ID_NUMBER', labels: ['rechnungsnummer', 'rechnungsnr', 'invoicenumber', 'invoiceno'] },
  { type: 'ID_NUMBER', labels: ['documentid', 'docid'] },
];

function mapMatchToDetection(page: ExtractedPage, type: PiiType, matchText: string, start: number, end: number, source: DetectionSource, confidence: number, explain?: string): Detection {
  const overlapping = page.spans.filter((span) => span.start < end && span.end > start);
  const normalizedMatch = matchText.toLowerCase().replace(/\s+/g, ' ').trim();
  const fallbackItems =
    overlapping.length > 0
      ? overlapping.map((entry) => entry.item)
      : (() => {
          // Fallback: search items by text content. Only take the FIRST matching item
          // to avoid merging bboxes from multiple unrelated positions on the page
          // (e.g., "Lara Meier" appearing in both "Name:" and "Insured person:" fields).
          const matched = page.items.filter((item) => {
            const itemText = item.text.toLowerCase().replace(/\s+/g, ' ').trim();
            if (!itemText) return false;
            if (itemText.includes(normalizedMatch) || normalizedMatch.includes(itemText)) return true;
            const matchTokens = normalizedMatch.split(' ').filter((token) => token.length > 2);
            return matchTokens.some((token) => itemText.includes(token));
          });
          // If multiple items match, take only the first one to avoid bbox spanning
          return matched.length > 0 ? [matched[0]] : [];
        })();

  const segments = fallbackItems.map((item) => {
    // pdf.js text `y` is close to baseline; translate to a glyph-covering box.
    const effectiveHeight = Math.max(item.height, 8);

    // Sub-item coordinate estimation: when detection text is a substring of the item text,
    // estimate x-offset and width proportionally based on character position.
    let itemX = item.x;
    let itemWidth = Math.max(item.width, 8);
    const itemTextLower = item.text.toLowerCase().replace(/\s+/g, ' ');
    const matchLower = normalizedMatch;
    const subIdx = itemTextLower.indexOf(matchLower);
    if (subIdx > 0 && item.text.length > matchText.length && item.width > 0) {
      const charWidth = item.width / item.text.length;
      itemX = item.x + subIdx * charWidth;
      itemWidth = Math.max(matchText.length * charWidth, 8);
    } else if (subIdx === -1 && item.text.length > 0 && item.width > 0) {
      // Token-level matching: find matching tokens and estimate position
      const tokens = matchText.split(/\s+/);
      for (const token of tokens) {
        const tokenIdx = itemTextLower.indexOf(token.toLowerCase());
        if (tokenIdx >= 0) {
          const charWidth = item.width / item.text.length;
          itemX = item.x + tokenIdx * charWidth;
          itemWidth = Math.max(token.length * charWidth, 8);
          break;
        }
      }
    }

    return {
      x: itemX,
      y: item.y - effectiveHeight * 0.22,
      width: itemWidth,
      height: Math.max(effectiveHeight * 1.08, 10),
    };
  });

  const bbox = segments.length
    ? {
        x: Math.min(...segments.map((segment) => segment.x)),
        y: Math.min(...segments.map((segment) => segment.y)),
        width:
          Math.max(...segments.map((segment) => segment.x + segment.width)) -
          Math.min(...segments.map((segment) => segment.x)),
        height:
          Math.max(...segments.map((segment) => segment.y + segment.height)) -
          Math.min(...segments.map((segment) => segment.y)),
      }
    : { x: 0, y: 0, width: 0, height: 0 };

  return {
    id: nextDetectionId(),
    type,
    text: matchText,
    page: page.page,
    bbox,
    segments,
    start,
    end,
    confidence,
    source,
    ...(explain ? { explain } : {}),
  };
}

function resolvePersonOverAddress(detections: Detection[]): Detection[] {
  const personByText = new Map<string, Detection>();
  const addressCandidates: Detection[] = [];

  for (const d of detections) {
    const norm = d.text.trim().toLowerCase().replace(/\s+/g, ' ');
    const pageKey = `${d.page}|${norm}`;
    if (d.type === 'PERSON') {
      personByText.set(pageKey, d);
    } else if (d.type === 'ADDRESS') {
      addressCandidates.push(d);
    }
  }

  const dropAddress = (d: Detection): boolean => {
    const norm = d.text.trim().toLowerCase().replace(/\s+/g, ' ');
    const pageKey = `${d.page}|${norm}`;
    const hasPerson = personByText.has(pageKey);
    const looksLikeName = isLikelyPersonContextValue(d.text) && !isLikelyStreetLine(d.text) && !isLikelyPostalCityLine(d.text);
    return hasPerson && looksLikeName;
  };

  return detections.filter((d) => d.type !== 'ADDRESS' || !dropAddress(d));
}

function overlapsOrSameEntity(a: Detection, b: Detection): boolean {
  if (a.page !== b.page) return false;
  const aHasSpan = typeof a.start === 'number' && typeof a.end === 'number' && a.end > a.start;
  const bHasSpan = typeof b.start === 'number' && typeof b.end === 'number' && b.end > b.start;
  if (aHasSpan && bHasSpan) {
    return a.start! < b.end! && a.end! > b.start!;
  }
  return true;
}

function deduplicateDetections(detections: Detection[], skipContainment = false): Detection[] {
  const byKey = new Map<string, Detection>();

  detections.forEach((detection) => {
    const normalizedText = normalizeDetectionTextForType(detection.type, detection.text);
    const key = `${detection.page}|${detection.type}|${detection.start}|${detection.end}|${normalizedText}`;
    const existing = byKey.get(key);

    if (!existing || detection.confidence > existing.confidence) {
      byKey.set(key, detection);
    }
  });

  let result = Array.from(byKey.values());

  // Collapse overlapping same page+type+normalizedText (applies to all entity types)
  const kept: Detection[] = [];
  const sorted = [...result].sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  for (const d of sorted) {
    const norm = normalizeDetectionTextForType(d.type, d.text);
    const isDuplicate = kept.some(
      (k) =>
        k.page === d.page &&
        k.type === d.type &&
        normalizeDetectionTextForType(k.type, k.text) === norm &&
        overlapsOrSameEntity(k, d),
    );
    if (!isDuplicate) kept.push(d);
  }

  if (skipContainment) {
    return kept.sort((a, b) => a.page - b.page || (a.start ?? 0) - (b.start ?? 0));
  }

  const shouldApplyContainment = (candidate: Detection, other: Detection): boolean => {
    if (candidate.page !== other.page || candidate.type !== other.type) return false;
    const candidateNorm = normalizeDetectionTextForType(candidate.type, candidate.text);
    const otherNorm = normalizeDetectionTextForType(other.type, other.text);
    if (candidateNorm.length <= otherNorm.length || !candidateNorm.includes(otherNorm)) return false;

    // Never let tiny or fragmentary NER tokens remove a fuller context/regex match.
    if (other.source === 'ner' && candidate.source !== 'ner') return false;

    if (candidate.type === 'PERSON') {
      const otherWordCount = other.text.trim().split(/\s+/).length;
      const candidateWordCount = candidate.text.trim().split(/\s+/).length;
      if (otherWordCount < 2 && candidateWordCount >= 2) return false;
      if (other.text.trim().length < 5 && candidate.text.trim().length >= 5) return false;
    }

    if (candidate.type === 'ADDRESS') {
      if (other.text.trim().length < 6 && candidate.text.trim().length >= 6) return false;
      if (candidate.text.trim().length - other.text.trim().length >= 3) return false;
      if (/[,:]/.test(candidate.text) && !/[,:]/.test(other.text)) return false;
    }

    return true;
  };

  // Containment dedup: if a shorter detection's text is fully contained in a longer one
  // on the same page+type, remove the longer (noisier) one.
  const afterContainment: Detection[] = [];
  for (const d of kept) {
    const subsumedByOther = kept.some(
      (k) => k !== d && shouldApplyContainment(d, k),
    );
    if (!subsumedByOther) afterContainment.push(d);
  }

  return afterContainment.sort((a, b) => a.page - b.page || (a.start ?? 0) - (b.start ?? 0));
}

export function deduplicateMergedDetections(detections: Detection[]): Detection[] {
  return deduplicateDetections(detections);
}

function normalizeDetectionTextForType(type: PiiType, text: string): string {
  if (type === 'PHONE' || type === 'IBAN' || type === 'AVS_NUMBER' || type === 'ID_NUMBER') {
    return text.replace(/\s+/g, '').replace(/[()./-]/g, '').toLowerCase();
  }
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function detectWithContext(page: ExtractedPage): Detection[] {
  const detections: Detection[] = [];

  CONTEXT_RULES.forEach((rule) => {
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
    let match: RegExpExecArray | null = regex.exec(page.text);

    while (match) {
      const value = match[rule.valueGroup];
      if (value) {
        const offsetInMatch = match[0].indexOf(value);
        if (offsetInMatch >= 0) {
          const start = match.index + offsetInMatch;
          const end = start + value.length;
          const labelMatch = rule.pattern.source.match(/\b\(([^)]+)\)/);
          const contextExplain = `Found near "${labelMatch?.[1] ?? 'label'}" label. Confidence: 0.98`;
          detections.push(mapMatchToDetection(page, rule.type, value, start, end, 'context', 0.98, contextExplain));
        }
      }
      match = regex.exec(page.text);
    }
  });

  return detections;
}

function normalizeLabel(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function isLikelyLabelToken(text: string): boolean {
  const normalized = normalizeLabel(text);
  return LAYOUT_LABEL_RULES.some((rule) => rule.labels.some((label) => normalized.includes(label)));
}

function isLikelyEmail(text: string): boolean {
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/u.test(text.trim());
}

function hasBusinessContext(pageText: string, start: number, end: number): boolean {
  const left = Math.max(0, start - 72);
  const right = Math.min(pageText.length, end + 72);
  const window = pageText.slice(left, right).toLowerCase();
  return BUSINESS_CONTEXT_HINTS.some((hint) => window.includes(hint));
}

function hasPersonFieldContext(pageText: string, start: number, end: number): boolean {
  const left = Math.max(0, start - 48);
  const right = Math.min(pageText.length, end + 24);
  const window = pageText.slice(left, right).toLowerCase();
  return /\b(vorname|familienname|nachname|name|patient(?: name)?|insured person|insured|empf[aä]nger|recipient|kontoinhaber|account holder|mieter|tenant|nombre|apellido|prenom|pr[eé]nom|nom(?: complet)?|nom de famille|cognome|rechnungsadresse|lieferadresse|billing address|shipping address)\b/.test(window);
}

function hasPhoneFieldContext(pageText: string, start: number, end: number): boolean {
  const left = Math.max(0, start - 48);
  const right = Math.min(pageText.length, end + 24);
  const window = pageText.slice(left, right).toLowerCase();
  return /\b(phone|tel(?:efon|éphone|efono|éfono)?|fax|handy|mobile|natel|portable|cellulare|móvil|movil|kontakt|contact)\b/.test(window);
}

function hasAddressFieldContext(pageText: string, start: number, end: number): boolean {
  const left = Math.max(0, start - 48);
  const right = Math.min(pageText.length, end + 24);
  const window = pageText.slice(left, right).toLowerCase();
  return /\b(address|adresse|direcci[oó]n|indirizzo|geburtsort|place of birth|lugar de nacimiento|lieu de naissance|luogo di nascita|rechnungsadresse|lieferadresse|billing address|shipping address)\b/.test(window);
}

function hasBusinessAddressContext(pageText: string, start: number, end: number): boolean {
  const left = Math.max(0, start - 72);
  const right = Math.min(pageText.length, end + 48);
  const window = pageText.slice(left, right).toLowerCase();
  return /\b(registrierte adresse|registered address|verkauft durch|sold by|standort|location|mietbeginn|pickup location|erwartete rückgabe|erwartete rueckgabe|return location|halter|owner)\b/.test(window);
}

function hasAdjacentRecipientBlock(pageText: string, start: number, end: number, type: 'PERSON' | 'ADDRESS'): boolean {
  const lines = splitLinesWithRanges(pageText);
  const currentIndex = lines.findIndex((line) => start >= line.start && end <= line.end);
  if (currentIndex < 0) return false;

  const current = lines[currentIndex]?.text ?? '';
  const prev = lines[currentIndex - 1]?.text ?? '';
  const next = lines[currentIndex + 1]?.text ?? '';
  const next2 = lines[currentIndex + 2]?.text ?? '';

  if (type === 'PERSON') {
    if (BUSINESS_ENTITY_HINTS.test(current)) return false;
    return isLikelyStreetLine(next) || isLikelyStreetLine(next2) || isLikelyStreetLine(prev);
  }

  return (
    isLikelyStandaloneNameLine(prev) ||
    isLikelyStandaloneNameLine(next) ||
    isLikelyPostalCityLine(prev) ||
    isLikelyPostalCityLine(next) ||
    isLikelyPostalCityLine(next2)
  );
}

function hasBusinessSectionLabelNearby(page: ExtractedPage, detection: Detection): boolean {
  const x = detection.bbox.x;
  const y = detection.bbox.y;

  return page.items.some((item) => {
    const text = item.text.trim();
    if (!text) return false;
    const normalized = normalizeLabel(text);
    const isBusinessLabel = ADDRESS_SECTION_LABELS
      .filter((rule) => rule.kind === 'business')
      .some((rule) => rule.labels.some((label) => normalized.includes(label)));

    if (!isBusinessLabel) return false;
    if (Math.abs(item.x - x) > 40) return false;
    if (item.y <= y) return false;
    if (item.y - y > 26) return false;
    return true;
  });
}

function hasRecipientBlockGeometry(page: ExtractedPage, detection: Detection, type: 'PERSON' | 'ADDRESS'): boolean {
  const x = detection.bbox.x;
  const y = detection.bbox.y;

  const aligned = page.items
    .filter((item) => item.text.trim().length > 0)
    .filter((item) => Math.abs(item.x - x) <= 28)
    .filter((item) => Math.abs(item.y - y) <= 42)
    .map((item) => item.text.trim());

  if (type === 'PERSON') {
    return aligned.some((text) => isLikelyStreetLine(text)) && aligned.some((text) => isLikelyPostalCityLine(text));
  }

  return aligned.some((text) => isLikelyPersonContextValue(text)) && aligned.some((text) => isLikelyPostalCityLine(text) || isLikelyStreetLine(text));
}

function isPlausibleContextValue(type: PiiType, text: string): boolean {
  if (type === 'EMAIL') return isLikelyEmail(text);
  if (type === 'PHONE') return isLikelyPhone(text);
  if (type === 'IBAN') return isLikelyIban(text);
  if (type === 'ADDRESS') return isLikelyAddressContextValue(text);
  if (type === 'PERSON') return isLikelyPersonContextValue(text);
  if (type === 'INSURANCE_NUMBER') {
    const t = text.trim();
    if (t.length < 6 || !/\d/.test(t)) return false;
    if (/\b(?:document id|via|address|adresse|claim|national)\b/i.test(t)) return false;
    // Reject monetary amounts (e.g., "4.897,30" or "1,234.56" or "€1234")
    if (/^[€$£CHF\s]*[\d.,\s]+$/.test(t) && /[.,]\d{2}$/.test(t)) return false;
    return true;
  }
  if (type === 'AVS_NUMBER') {
    const t = text.replace(/\s+/g, '').replace(/[.:\-]/g, '');
    return /^756\d{10}$/.test(t);
  }
  if (type === 'DATE_OF_BIRTH') {
    const t = text.trim();
    // Must look like a date: DD.MM.YYYY, DD/MM/YYYY, YYYY-MM-DD, or written month
    if (!/\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(t) && !/\d{4}-\d{2}-\d{2}/.test(t) &&
        !/\d{1,2}\.\s?(?:januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember|january|february|march|may|june|july|october|december)/i.test(t)) {
      return false;
    }
    return true;
  }
  if (type === 'ID_NUMBER') {
    const t = text.trim();
    // Must contain at least one digit and be at least 4 chars
    if (t.length < 4 || !/\d/.test(t)) return false;
    if (/^page\s+\d+\s*\/\s*\d+$/iu.test(t)) return false;
    // Reject pure words (no digits = not an ID)
    if (/^[A-Za-zÀ-ÿ\s]+$/.test(t)) return false;
    // Reject monetary amounts
    if (/^[€$£CHF\s]*[\d.,\s]+$/.test(t) && /[.,]\d{2}$/.test(t)) return false;
    return true;
  }
  if (type === 'PATIENT_ID') {
    const t = text.trim();
    if (t.length < 4 || !/\d/.test(t)) return false;
    if (/\b(?:national|ahv|avs)\b/i.test(t)) return false;
    return true;
  }
  return text.trim().length > 1;
}

function resolveRuleForLabel(labelText: string): LayoutLabelRule | null {
  const normalized = normalizeLabel(labelText);
  for (const rule of LAYOUT_LABEL_RULES) {
    if (rule.labels.some((label) => normalized.includes(label))) {
      return rule;
    }
  }
  return null;
}

function resolveAddressSectionLabel(labelText: string): AddressSectionLabel | null {
  const normalized = normalizeLabel(labelText);
  for (const rule of ADDRESS_SECTION_LABELS) {
    if (rule.labels.some((label) => normalized.includes(label))) {
      return rule;
    }
  }
  return null;
}

function extractInlineValueFromLabelText(labelText: string, labels: string[]): string | null {
  const raw = labelText.trim();
  if (!raw) return null;

  for (const label of labels) {
    const pattern = new RegExp(`\\b${label.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\b\\s*[:\\-]?\\s*(.+)$`, 'iu');
    const match = pattern.exec(raw);
    if (!match) continue;
    const value = match[1]?.trim();
    if (!value || value.length < 2) continue;
    return value;
  }

  return null;
}

function detectWithLayoutContext(page: ExtractedPage): Detection[] {
  const detections: Detection[] = [];

  for (const labelItem of page.items) {
    const rule = resolveRuleForLabel(labelItem.text);
    if (!rule) continue;

    // Some PDFs combine label and value in one text item: "Familienname Max Mustermann"
    const inlineValue = extractInlineValueFromLabelText(labelItem.text, rule.labels);
    if (inlineValue && isPlausibleContextValue(rule.type, inlineValue)) {
      const itemSpan = page.spans.find((span) => span.item === labelItem);
      const baseText = labelItem.text;
      const inlineStartInItem = baseText.toLowerCase().indexOf(inlineValue.toLowerCase());

      if (inlineStartInItem >= 0) {
        const start = itemSpan ? itemSpan.start + inlineStartInItem : -1;
        const end = start + inlineValue.length;
        if (start >= 0) {
          detections.push(mapMatchToDetection(page, rule.type, inlineValue, start, end, 'context', 0.99));
          if (rule.type === 'ADDRESS') {
            pushAddressContinuationDetection(page, labelItem, undefined, detections);
          }
          continue;
        }

        const range = findTextRange(page.text, inlineValue);
        if (range) {
          detections.push(mapMatchToDetection(page, rule.type, inlineValue, range.start, range.end, 'context', 0.99));
          if (rule.type === 'ADDRESS') {
            pushAddressContinuationDetection(page, labelItem, undefined, detections);
          }
          continue;
        }
      }
    }

    const sameLineCandidates = page.items
      .filter((item) => item !== labelItem)
      .filter((item) => Math.abs(item.y - labelItem.y) <= Math.max(2, labelItem.height * 0.5))
      .filter((item) => item.x > labelItem.x + labelItem.width + 1)
      .sort((a, b) => a.x - b.x);

    const belowCandidates = page.items
      .filter((item) => item !== labelItem)
      .filter((item) => item.y < labelItem.y)
      .filter((item) => labelItem.y - item.y <= Math.max(26, labelItem.height * 2.8))
      .filter((item) => {
        const centerX = item.x + item.width / 2;
        return centerX >= labelItem.x - 4 && centerX <= labelItem.x + Math.max(labelItem.width * 2.4, 60);
      })
      .sort((a, b) => b.y - a.y);

    const valueItem =
      sameLineCandidates.find((item) => !isLikelyLabelToken(item.text.trim())) ??
      belowCandidates.find((item) => !isLikelyLabelToken(item.text.trim()));
    if (!valueItem) continue;

    const valueText = valueItem.text.trim();
    if (!valueText || valueText.length < 2) continue;
    if (!isPlausibleContextValue(rule.type, valueText)) continue;
    // Do not tag recipient names as ADDRESS — address-section labels often have the name on the first line
    if (rule.type === 'ADDRESS' && isLikelyPersonContextValue(valueText)) continue;

    const valueSpan = page.spans.find((span) => span.item === valueItem);
    const range = valueSpan ? { start: valueSpan.start, end: valueSpan.end } : findTextRange(page.text, valueText);
    if (!range) continue;

    detections.push(
      mapMatchToDetection(
        page,
        rule.type,
        valueText,
        range.start,
        range.end,
        'context',
        0.99,
      ),
    );

    if (rule.type === 'ADDRESS') {
      pushAddressContinuationDetection(page, labelItem, valueItem, detections);
    }
  }

  return detections;
}

function pushAddressContinuationDetection(
  page: ExtractedPage,
  labelItem: ExtractedPage['items'][number],
  valueItem: ExtractedPage['items'][number] | undefined,
  detections: Detection[],
) {
  const continuationItem = page.items
    .filter((item) => item !== labelItem && item !== valueItem)
    .filter((item) => item.y < labelItem.y)
    .filter((item) => labelItem.y - item.y <= Math.max(42, labelItem.height * 3.2))
    .filter((item) => {
      const centerX = item.x + item.width / 2;
      return centerX >= labelItem.x - 4 && centerX <= labelItem.x + Math.max(labelItem.width * 2.4, 80);
    })
    .sort((a, b) => b.y - a.y)
    .find((item) => isLikelyPostalCityLine(item.text.trim()));

  if (!continuationItem) return;

  const continuationText = continuationItem.text.trim();
  const continuationSpan = page.spans.find((span) => span.item === continuationItem);
  const continuationRange = continuationSpan
    ? { start: continuationSpan.start, end: continuationSpan.end }
    : findTextRange(page.text, continuationText);
  if (!continuationRange) return;

  detections.push(
    mapMatchToDetection(
      page,
      'ADDRESS',
      continuationText,
      continuationRange.start,
      continuationRange.end,
      'context',
      0.99,
    ),
  );
}

function detectLabeledAddressSections(page: ExtractedPage): Detection[] {
  const detections: Detection[] = [];

  for (const labelItem of page.items) {
    const section = resolveAddressSectionLabel(labelItem.text);
    if (!section || section.kind !== 'recipient') continue;

    const candidates = page.items
      .filter((item) => item !== labelItem)
      .filter((item) => item.text.trim().length > 0)
      .filter((item) => item.y < labelItem.y)
      .filter((item) => labelItem.y - item.y <= 90)
      .filter((item) => item.x >= labelItem.x - 8 && item.x <= labelItem.x + 220)
      .sort((a, b) => b.y - a.y || a.x - b.x);

    const lines: typeof candidates = [];
    for (const item of candidates) {
      const text = item.text.trim();
      if (!text) continue;
      if (resolveRuleForLabel(text) || resolveAddressSectionLabel(text)) continue;
      if (lines.some((existing) => Math.abs(existing.y - item.y) <= Math.max(2, item.height * 0.4))) continue;
      lines.push(item);
      if (lines.length === 3) break;
    }

    const [nameItem, streetItem, cityItem] = lines;

    if (nameItem && isLikelyPersonContextValue(nameItem.text)) {
      const span = page.spans.find((entry) => entry.item === nameItem);
      const range = span ? { start: span.start, end: span.end } : findTextRange(page.text, nameItem.text.trim());
      if (range) {
        detections.push(mapMatchToDetection(page, 'PERSON', nameItem.text.trim(), range.start, range.end, 'context', 0.99));
      }
    }

    if (streetItem && isLikelyStreetLine(streetItem.text)) {
      const span = page.spans.find((entry) => entry.item === streetItem);
      const range = span ? { start: span.start, end: span.end } : findTextRange(page.text, streetItem.text.trim());
      if (range) {
        detections.push(mapMatchToDetection(page, 'ADDRESS', streetItem.text.trim(), range.start, range.end, 'context', 0.99));
      }
    }

    if (cityItem && isLikelyPostalCityLine(cityItem.text)) {
      const span = page.spans.find((entry) => entry.item === cityItem);
      const range = span ? { start: span.start, end: span.end } : findTextRange(page.text, cityItem.text.trim());
      if (range) {
        detections.push(mapMatchToDetection(page, 'ADDRESS', cityItem.text.trim(), range.start, range.end, 'context', 0.99));
      }
    }
  }

  return detections;
}

function splitLinesWithRanges(text: string): LineRange[] {
  const lines = text.split('\n');
  const ranges: LineRange[] = [];
  let cursor = 0;

  for (const line of lines) {
    const start = text.indexOf(line, cursor);
    const end = start + line.length;
    ranges.push({ text: line.trim(), start, end });
    cursor = end + 1;
  }

  return ranges.filter((entry) => entry.text.length > 0);
}

function findTextRange(text: string, needle: string): { start: number; end: number } | null {
  const normalizedNeedle = needle.trim();
  if (!normalizedNeedle) return null;

  const directStart = text.indexOf(normalizedNeedle);
  if (directStart >= 0) {
    return { start: directStart, end: directStart + normalizedNeedle.length };
  }

  const escaped = normalizedNeedle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const relaxedPattern = escaped.replace(/\s+/g, '\\s+');
  const regex = new RegExp(relaxedPattern, 'i');
  const match = regex.exec(text);
  if (!match) return null;

  return { start: match.index, end: match.index + match[0].length };
}

function isLikelyStreetLine(text: string): boolean {
  const cleaned = text.trim();
  if (!/\d/.test(cleaned)) return false;

  const streetWords =
    /(straße|strasse|str\.|street|st\.|road|rd\.|avenue|ave\.|boulevard|blvd\.|weg|gasse|platz|allee|via|rue|chemin)/iu;

  return streetWords.test(cleaned);
}

function isLikelyPostalCityLine(text: string): boolean {
  const cleaned = text.trim();
  return /^\d{4,5}\s+[A-Za-zÀ-ÖØ-öø-ÿ.'’ -]{2,}(?:,\s?[A-Z]{2})?$/u.test(cleaned);
}

function isLikelyStandaloneNameLine(text: string): boolean {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  const normalized = cleaned
    .replace(/\b(?:dr|mr|mrs|ms|prof|frau|herr|monsieur|madame|señor(?:a)?|signor(?:a)?)\.?\s+/gi, '')
    // Strip common field labels before name evaluation
    .replace(/\b(?:name|patient|vorname|nachname|familienname|recipient|empf[aä]nger)\s*[:]\s*/gi, '')
    .replace(/[,:;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized.length < 6 || normalized.length > 70) return false;
  if (/\d/.test(normalized)) return false;

  const stopTokens = new Set([
    'apotheke',
    'enterprise',
    'deutschland',
    'fortuna',
    'shop',
    'kraftfahrt',
    'bundesamt',
    'hospital',
    'university',
    'department',
    'invoice',
    'insurance',
    'office',
    'notice',
    'document',
    'synthetic',
    'social',
  ]);

  const tokens = normalized.split(' ');
  if (tokens.length < 2 || tokens.length > 6) return false;
  if (tokens.some((token) => stopTokens.has(token.toLowerCase()))) return false;
  if (tokens.some((token) => NON_PII_PERSON_TOKENS.has(token.toLowerCase()))) return false;
  if (tokens.some((token) => token.length > 18)) return false;

  // Require at least one reasonably long word to avoid matching short initials or
  // common non-person tokens (e.g., "Al Li").
  if (tokens.filter((token) => token.length >= 4).length < 1) return false;
  if (NON_PII_FINANCIAL_LINE_HINTS.some((hint) => normalized.toLowerCase().includes(hint))) return false;

  return tokens.every((token) => /^[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’-]{1,30}$/u.test(token));
}

function detectStandaloneBlocks(page: ExtractedPage): Detection[] {
  const detections: Detection[] = [];
  const lines = splitLinesWithRanges(page.text);

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!isLikelyStandaloneNameLine(line.text)) continue;

    const nextLine = lines[index + 1]?.text?.trim();
    const hasAddressBelow = nextLine && (isLikelyStreetLine(nextLine) || isLikelyPostalCityLine(nextLine));
    if (!hasAddressBelow) continue;

    // Strip label prefix for cleaner detection text
    const strippedName = line.text.replace(/\b(?:name|patient|vorname|nachname|familienname|recipient|empf[aä]nger)\s*[:]\s*/gi, '').trim();
    const nameOffset = line.text.indexOf(strippedName);
    const nameStart = nameOffset >= 0 ? line.start + nameOffset : line.start;
    const nameEnd = nameStart + strippedName.length;
    detections.push(
      mapMatchToDetection(page, 'PERSON', strippedName, nameStart, nameEnd, 'context', 0.94),
    );

    const line2 = lines[index + 1];
    if (line2 && isLikelyStreetLine(line2.text)) {
      detections.push(
        mapMatchToDetection(page, 'ADDRESS', line2.text, line2.start, line2.end, 'context', 0.93),
      );
    }

    const line3 = lines[index + 2];
    if (line3 && isLikelyPostalCityLine(line3.text)) {
      detections.push(
        mapMatchToDetection(page, 'ADDRESS', line3.text, line3.start, line3.end, 'context', 0.93),
      );
    }
  }

  // Fallback: detect using item geometry when page text lines are flattened.
  const textItems = page.items.filter((item) => item.text.trim().length > 0);
  for (const nameItem of textItems) {
    const nameText = nameItem.text.trim();
    if (!isLikelyStandaloneNameLine(nameText)) continue;
    const belowAligned = textItems
      .filter((item) => item !== nameItem)
      .filter((item) => item.y < nameItem.y)
      .filter((item) => nameItem.y - item.y <= 60)
      .filter((item) => Math.abs(item.x - nameItem.x) <= 28)
      .sort((a, b) => b.y - a.y);
    const hasAddressBelow = belowAligned.some((i) => isLikelyStreetLine(i.text)) || belowAligned.some((i) => isLikelyPostalCityLine(i.text));
    if (!hasAddressBelow) continue;

    const nameSpan = page.spans.find((span) => span.item === nameItem);
    const nameRange = nameSpan
      ? { start: nameSpan.start, end: nameSpan.end }
      : findTextRange(page.text, nameText);
    if (!nameRange) continue;

    const strippedGeoName = nameText.replace(/\b(?:name|patient|vorname|nachname|familienname|recipient|empf[aä]nger)\s*[:]\s*/gi, '').trim();
    const geoNameOffset = nameText.indexOf(strippedGeoName);
    const geoNameStart = geoNameOffset >= 0 ? nameRange.start + geoNameOffset : nameRange.start;
    const geoNameEnd = geoNameStart + strippedGeoName.length;
    detections.push(
      mapMatchToDetection(page, 'PERSON', strippedGeoName, geoNameStart, geoNameEnd, 'context', 0.94),
    );

    const streetItem = belowAligned.find((item) => isLikelyStreetLine(item.text));
    if (streetItem) {
      const streetSpan = page.spans.find((span) => span.item === streetItem);
      const streetRange = streetSpan
        ? { start: streetSpan.start, end: streetSpan.end }
        : findTextRange(page.text, streetItem.text.trim());
      if (streetRange) {
        detections.push(
          mapMatchToDetection(page, 'ADDRESS', streetItem.text.trim(), streetRange.start, streetRange.end, 'context', 0.93),
        );
      }
    }

    const cityItem = belowAligned.find((item) => isLikelyPostalCityLine(item.text));
    if (cityItem) {
      const citySpan = page.spans.find((span) => span.item === cityItem);
      const cityRange = citySpan
        ? { start: citySpan.start, end: citySpan.end }
        : findTextRange(page.text, cityItem.text.trim());
      if (cityRange) {
        detections.push(
          mapMatchToDetection(page, 'ADDRESS', cityItem.text.trim(), cityRange.start, cityRange.end, 'context', 0.93),
        );
      }
    }
  }

  return detections;
}

function detectDeclarationTableRows(page: ExtractedPage): DeclarationTableResult {
  const detections: Detection[] = [];
  const consumedLineStarts = new Set<number>();
  const lines = splitLinesWithRanges(page.text);

  for (let index = 0; index < lines.length; index += 1) {
    const header = lines[index];
    if (!/\bsurname and first name\b/i.test(header.text) || !/\bdate of birth\b/i.test(header.text)) {
      continue;
    }

    const row = lines[index + 1];
    if (!row) continue;

    const rowText = row.text.replace(/\s+/g, ' ').trim();
    const dateMatch = /([0-3]?\d[./-][01]?\d[./-](?:19|20)?\d{2})/.exec(rowText);
    if (!dateMatch) continue;

    const personMatch = /^\s*(\[[A-Z_0-9]+\]|[A-ZÀ-ÖØ-Ý][\p{L}'’.-]{1,30}(?:\s+[A-ZÀ-ÖØ-Ý][\p{L}'’.-]{1,30}){1,4})/u.exec(rowText);
    if (personMatch) {
      const personStart = row.start + rowText.indexOf(personMatch[1]);
      const personEnd = personStart + personMatch[1].length;
      detections.push(mapMatchToDetection(page, 'PERSON', personMatch[1], personStart, personEnd, 'context', 0.97));
    }

    const dobStart = row.start + dateMatch.index;
    const dobEnd = dobStart + dateMatch[1].length;
    detections.push(mapMatchToDetection(page, 'DATE_OF_BIRTH', dateMatch[1], dobStart, dobEnd, 'context', 0.99));
    consumedLineStarts.add(row.start);
  }

  return { detections, consumedLineStarts };
}

function detectHeaderRecipientBlocks(page: ExtractedPage): Detection[] {
  const detections: Detection[] = [];
  const textItems = page.items.filter((item) => item.text.trim().length > 0);

  for (const nameItem of textItems) {
    const nameText = nameItem.text.trim();
    if (!isLikelyPersonContextValue(nameText)) continue;
    if (BUSINESS_ENTITY_HINTS.test(nameText)) continue;

    const senderAbove = textItems.some((item) => {
      if (item === nameItem) return false;
      if (item.y <= nameItem.y) return false;
      if (item.y - nameItem.y > 28) return false;
      if (Math.abs(item.x - nameItem.x) > 24) return false;
      return BUSINESS_ENTITY_HINTS.test(item.text) || /·/.test(item.text);
    });
    if (!senderAbove) continue;

    const belowAligned = textItems
      .filter((item) => item !== nameItem)
      .filter((item) => item.y < nameItem.y)
      .filter((item) => nameItem.y - item.y <= 40)
      .filter((item) => Math.abs(item.x - nameItem.x) <= 24)
      .sort((a, b) => b.y - a.y);

    const streetItem = belowAligned.find((item) => isLikelyStreetLine(item.text));
    const cityItem = belowAligned.find((item) => isLikelyPostalCityLine(item.text));
    if (!streetItem || !cityItem) continue;

    const nameSpan = page.spans.find((span) => span.item === nameItem);
    const nameRange = nameSpan ? { start: nameSpan.start, end: nameSpan.end } : findTextRange(page.text, nameText);
    if (nameRange) {
      detections.push(mapMatchToDetection(page, 'PERSON', nameText, nameRange.start, nameRange.end, 'context', 0.95));
    }

    const streetSpan = page.spans.find((span) => span.item === streetItem);
    if (streetSpan) {
      detections.push(mapMatchToDetection(page, 'ADDRESS', streetItem.text.trim(), streetSpan.start, streetSpan.end, 'context', 0.95));
    }

    const citySpan = page.spans.find((span) => span.item === cityItem);
    if (citySpan) {
      detections.push(mapMatchToDetection(page, 'ADDRESS', cityItem.text.trim(), citySpan.start, citySpan.end, 'context', 0.95));
    }
  }

  return detections;
}

function expandToLineDetections(page: ExtractedPage, detections: Detection[]): Detection[] {
  const lines = splitLinesWithRanges(page.text);
  const expanded: Detection[] = [];

  for (const detection of detections) {
    if (detection.page !== page.page) continue;
    if (typeof detection.start !== 'number' || typeof detection.end !== 'number') continue;

    const line = lines.find((entry) => detection.start! >= entry.start && detection.end! <= entry.end);
    if (!line) continue;
    if (line.text.length < 4 || line.text.length > 180) continue;
    const lowered = line.text.toLowerCase();
    if (NON_PII_FINANCIAL_LINE_HINTS.some((hint) => lowered.includes(hint))) continue;
    if (!AGGRESSIVE_LINE_LABEL_HINTS.test(line.text) && !AGGRESSIVE_LINE_SALUTATION_HINTS.test(line.text)) continue;

    // Full-line expansion should focus on privacy-bearing fields, not generic dates/amount lines.
    if (!['PERSON', 'ADDRESS', 'EMAIL', 'PHONE', 'IBAN', 'PATIENT_ID', 'INSURANCE_NUMBER', 'AVS_NUMBER'].includes(detection.type)) {
      continue;
    }

    const coverage = (detection.end - detection.start) / Math.max(line.end - line.start, 1);
    if (coverage < 0.25 && !AGGRESSIVE_LINE_SALUTATION_HINTS.test(line.text)) continue;

    expanded.push(
      mapMatchToDetection(page, detection.type, line.text, line.start, line.end, 'context', Math.max(0.85, detection.confidence - 0.05)),
    );
  }

  return expanded;
}

function isLikelyPhone(text: string): boolean {
  const compact = text.replace(/\s+/g, '');
  const digitsOnly = compact.replace(/[^\d]/g, '');
  if (digitsOnly.length < 10 || digitsOnly.length > 15) return false;

  // Require explicit international prefix (+..) or local leading 0/00.
  const normalized = compact.replace(/[()-]/g, '');
  if (!(normalized.startsWith('+') || normalized.startsWith('0'))) return false;

  // Reject strings containing decimal amounts (e.g. "180.00", "48.50").
  if (/\d+\.\d{2}\b/.test(text.trim())) return false;

  // Reject common date-like values that were split oddly by PDF extraction.
  if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(text.trim())) return false;
  if (/^\d{1,2}[./-]\d{4}(?:[./-]\d{1,2}[./-]\d{4})+$/.test(text.trim())) return false;
  if (/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(text.trim())) return false;
  // Allow compact numbers: 0-prefix with 10–15 digits (German mobile e.g. 015164624318)
  if (/^\d+$/.test(text.trim())) {
    return (normalized.startsWith('00') || normalized.startsWith('0')) && digitsOnly.length >= 10;
  }
  const separators = (text.match(/[.\s()-]/g) ?? []).length;
  if (separators < 2) return false;

  return true;
}

function isLikelyPerson(text: string): boolean {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  const normalized = cleaned
    .replace(/^[^:]{1,40}:\s*/u, '')
    .replace(/\b(?:dr|mr|mrs|ms|prof|frau|herr|monsieur|madame|señor(?:a)?|signor(?:a)?)\.?\s+/giu, '')
    .replace(/[,:;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;

  const stopTokens = new Set([
    'hospital',
    'invoice',
    'department',
    'statement',
    'summary',
    'service',
    'services',
    'payment',
    'details',
    'policy',
    'claim',
    'document',
    'synthetic',
    'notice',
    'annex',
    'office',
    'provider',
    'support',
  ]);

  if (NON_PII_FINANCIAL_LINE_HINTS.some((hint) => normalized.toLowerCase().includes(hint))) return false;
  if (/\d/.test(normalized)) return false;

  const parts = normalized.split(' ');
  if (parts.length < 2 || parts.length > 4) return false;
  if (parts.some((part) => part.length < 2)) return false;
  if (parts.some((part) => stopTokens.has(part.toLowerCase()))) return false;
  if (!parts.every((part) => /^[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ.'’-]+$/u.test(part))) return false;

  return true;
}

function isLikelyPersonContextValue(text: string): boolean {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  const normalized = cleaned
    .replace(/\b(?:dr|mr|mrs|ms|prof|frau|herr|monsieur|madame|señor(?:a)?|signor(?:a)?)\.?\s+/giu, '')
    .replace(/[,:;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;
  if (NON_PII_FINANCIAL_LINE_HINTS.some((hint) => normalized.toLowerCase().includes(hint))) return false;
  if (/\d/.test(normalized)) return false;
  if (BUSINESS_ENTITY_HINTS.test(normalized)) return false;

  const parts = normalized.split(' ');
  if (parts.length < 1 || parts.length > 6) return false;
  if (parts.some((part) => NON_PII_PERSON_TOKENS.has(part.toLowerCase()))) return false;
  if (parts.some((part) => part.length > 18)) return false;

  // Require at least one reasonably long word to avoid matching short non-person tokens.
  if (parts.filter((part) => part.length >= 4).length < 1) return false;
  if (normalized.length < 4) return false;

  return parts.every((part) => /^[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ.'’-]{1,30}$/u.test(part));
}

function isLikelyAddress(text: string): boolean {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 6 || cleaned.length > 120) return false;
  const hasDigit = /\d/.test(cleaned);
  const hasLetter = /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(cleaned);
  if (!(hasDigit && hasLetter)) return false;

  const lowered = cleaned.toLowerCase();
  if (NON_PII_FINANCIAL_LINE_HINTS.some((hint) => lowered.includes(hint))) return false;
  if (/\b(position|anzahl|preis|rabatt|steuer|gesamt|rechnungsdatum|leistungsdatum|fälligkeitsdatum)\b/i.test(cleaned)) {
    return false;
  }

  return true;
}

function isLikelyAddressContextValue(text: string): boolean {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (isLikelyAddress(cleaned)) return true;
  const parts = cleaned.split(' ');
  if (parts.length > 3) return false;
  return parts.every((part) => /^[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ.'-]{1,40}$/.test(part));
}

function hasDobContext(pageText: string, start: number, end: number): boolean {
  const left = Math.max(0, start - 48);
  const right = Math.min(pageText.length, end + 48);
  const window = pageText.slice(left, right).toLowerCase();
  return /(geburtsdatum|date of birth|dob|born\b|fecha de nacimiento|date de naissance|data di nascita|nato|nata|né(?:e)?\s)/.test(window);
}

function isLikelyIdNumber(text: string): boolean {
  const cleaned = text.trim();
  if (cleaned.length < 6) return false;
  if (/^\d{1,5}$/.test(cleaned)) return false;
  return /[A-Za-z]/.test(cleaned) || /\d{6,}/.test(cleaned);
}

const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27,
  BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20,
  EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27,
  GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30,
  KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22,
  MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25,
  QA: 29, RO: 24, RS: 22, SA: 24, SC: 31, SE: 24, SI: 19, SK: 24, SM: 27, ST: 25,
  SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

/**
 * MOD-97 checksum validation for IBAN (ISO 13616).
 * Returns true if the checksum is valid.
 */
export function validateIbanMod97(compact: string): boolean {
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let digits = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      digits += (code - 55).toString();
    } else {
      digits += ch;
    }
  }
  let remainder = 0;
  for (let i = 0; i < digits.length; i += 7) {
    const chunk = remainder.toString() + digits.slice(i, i + 7);
    remainder = parseInt(chunk, 10) % 97;
  }
  return remainder === 1;
}

export function isLikelyIban(text: string): boolean {
  const compact = text.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(compact)) return false;
  if (compact.length < 15 || compact.length > 34) return false;
  const country = compact.slice(0, 2);
  if (!(country in IBAN_LENGTHS)) return false;
  if (compact.length !== IBAN_LENGTHS[country]) return false;
  // Format and length are valid — accept it.
  // MOD-97 checksum is checked separately for confidence scoring.
  return true;
}

/**
 * Remove detections whose text matches any allow-list term.
 * Case-insensitive. Also compares with spaces stripped so OCR output
 * like "BEPABEPA" matches allow-list "Bepa Bepa".
 */
export function filterByAllowList(
  detections: Detection[],
  allowList: string[] | undefined,
): Detection[] {
  if (!allowList || allowList.length === 0) return detections;
  const normalized = allowList.map(term => term.toLowerCase().trim());
  const noSpaces = normalized.map(term => term.replace(/\s+/g, ''));
  return detections.filter(d => {
    const detText = d.text.toLowerCase().trim();
    const detNoSpaces = detText.replace(/\s+/g, '');
    return !normalized.some((term, i) =>
      detText === term || term.includes(detText) || detText.includes(term) ||
      detNoSpaces === noSpaces[i] || noSpaces[i].includes(detNoSpaces) || detNoSpaces.includes(noSpaces[i]),
    );
  });
}

/**
 * Create detections for every occurrence of deny-list terms in a page's text.
 * Case-insensitive matching. Each match becomes a high-confidence detection.
 */
export interface DenyListOptions {
  fuzzy?: boolean;
}

export function detectDenyListTerms(
  page: ExtractedPage,
  denyList: DenyListEntry[] | undefined,
  options?: DenyListOptions,
): Detection[] {
  if (!denyList || denyList.length === 0) return [];

  const detections: Detection[] = [];
  const useFuzzy = options?.fuzzy ?? false;

  for (const entry of denyList) {
    const termLower = entry.term.toLowerCase();
    const textLower = page.text.toLowerCase();
    let searchFrom = 0;
    let foundExact = false;

    // Exact matching (always runs)
    while (true) {
      const idx = textLower.indexOf(termLower, searchFrom);
      if (idx < 0) break;
      foundExact = true;
      const matchedText = page.text.slice(idx, idx + entry.term.length);
      detections.push(
        mapMatchToDetection(
          page,
          entry.type ?? 'ID_NUMBER',
          matchedText,
          idx,
          idx + entry.term.length,
          'context',
          0.95,
          `Matched deny list term. Confidence: 0.95`,
        ),
      );
      searchFrom = idx + entry.term.length;
    }

    // Fuzzy matching (only if enabled and no exact match was found for this term)
    if (useFuzzy && !foundExact) {
      const termLen = entry.term.length;
      for (let i = 0; i <= page.text.length - termLen; i++) {
        // Only start at word boundaries
        if (i > 0 && page.text[i - 1] !== ' ' && page.text[i - 1] !== '\n') continue;
        const window = page.text.slice(i, i + termLen);
        const result = fuzzyMatch(window, entry.term);
        if (result.matched && result.distance > 0) {
          const confidence = Math.max(0.95 - result.distance * 0.1, 0.75);
          detections.push(
            mapMatchToDetection(
              page,
              entry.type ?? 'ID_NUMBER',
              window,
              i,
              i + termLen,
              'context',
              confidence,
              `fuzzy matched deny list term (edit distance: ${result.distance}). Confidence: ${confidence.toFixed(2)}`,
            ),
          );
          i += termLen - 1;
        }
      }
    }
  }

  return detections;
}

export class PIIDetector {
  private model: ((text: string) => Promise<NERToken[]>) | null = null;
  private lastNerError: string | null = null;
  private activeNerModelId: string | null = null;

  getLastNerError(): string | null {
    return this.lastNerError;
  }

  getActiveNerModelId(): string | null {
    return this.activeNerModelId;
  }

  private getNerCandidates(preferred: 'multilingual-hrl' = 'multilingual-hrl'): string[] {
    if (preferred === 'multilingual-hrl') {
      return ['Xenova/bert-base-multilingual-cased-ner-hrl'];
    }
    return ['Xenova/bert-base-multilingual-cased-ner-hrl'];
  }

  async initializeNER(preferred: 'multilingual-hrl' = 'multilingual-hrl') {
    if (this.model) return;

    const enableNer = import.meta.env.VITE_ENABLE_NER !== 'false';

    if (!enableNer) {
      this.lastNerError = 'NER disabled (VITE_ENABLE_NER=false). Run locally with npm run ner:download for NER support.';
      throw new Error(this.lastNerError);
    }

    // Enforce locally hosted Xenova model files under public/models.
    env.allowLocalModels = true;
    env.allowRemoteModels = false;
    env.useBrowserCache = false;
        // Prefer WebGPU if available, fall back to WASM
        const providers = getPreferredExecutionProviders();
        if (typeof env.backends?.onnx !== 'undefined') {
          env.backends.onnx.executionProviders = providers;
        }
        debugDetectorLog(`[NER] Execution providers: ${providers.join(', ')}`);
    const errors: string[] = [];
    const candidates = this.getNerCandidates(preferred);

    for (const modelId of candidates) {
      try {
        await clearTransformersBrowserCache();
        await assertLocalModelAssetsAvailable(modelId);
        env.localModelPath = getLocalModelBasePath();
        const nerPipeline = await pipeline('token-classification', modelId);
        this.activeNerModelId = modelId;
        this.model = async (text: string) =>
          ((nerPipeline as unknown as (input: string, options?: Record<string, unknown>) => Promise<NERToken[]>) (
            text,
            { aggregation_strategy: 'simple' },
          ) as Promise<NERToken[]>);
        return;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`${modelId}: ${message}`);
      }
    }

    throw new Error(`Unable to load local NER model from /models. Run: npm run ner:download. ${errors.join(' | ')}`);
  }

  private async detectViaLocalNerService(
    text: string,
    minConfidence: number,
  ): Promise<Array<{ type: PiiType; start: number; end: number; score: number }>> {
    const response = await fetch('http://127.0.0.1:8787/detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        threshold: minConfidence,
        candidate_labels: [
          'name',
          'full_name',
          'address',
          'email',
          'phone',
          'iban',
          'id_number',
          'date_of_birth',
          'insurance_number',
          'patient_id',
          'avs_number',
          'ahv_number',
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Local NER HTTP ${response.status}`);
    }

    const payload = (await response.json()) as LocalNerResponse;
    if (!payload.ok) {
      throw new Error(payload.error ?? 'Local NER returned error');
    }

    const entities = payload.entities ?? [];
    const out: Array<{ type: PiiType; start: number; end: number; score: number }> = [];

    for (const entity of entities) {
      const label = entity.label ?? '';
      const type = normalizeLocalLabel(label);
      if (!type) continue;
      const start = typeof entity.start === 'number' ? entity.start : -1;
      const end = typeof entity.end === 'number' ? entity.end : -1;
      const score = typeof entity.score === 'number' ? entity.score : 0.9;
      if (start < 0 || end <= start) continue;
      if (score < minConfidence) continue;
      out.push({ type, start, end, score });
    }

    return out;
  }

  async detect(pdf: ExtractedPdf, options: DetectionOptions = {}): Promise<Detection[]> {
  const minConfidence = options.minConfidence ?? 0.75;
  const useRegex = options.useRegex ?? true;
  const useNER = options.useNER ?? true;
  const requireNER = options.requireNER ?? false;
  const aggressiveLineMode = options.aggressiveLineMode ?? false;
    const nerModel = options.nerModel ?? 'multilingual-hrl';
  const useLocalNerService = options.useLocalNerService ?? false;
  this.lastNerError = null;

    const allDetections: Detection[] = [];
    debugDetectorLog(`Starting detection for ${pdf.fileName}`, {
      pages: pdf.pages.length,
      options: {
        minConfidence,
        useRegex,
        useNER,
        requireNER,
        aggressiveLineMode,
        nerModel,
        useLocalNerService,
      },
    });

    for (const page of pdf.pages) {
      const pageDetections: Detection[] = [];
      // Deny list terms — always detected regardless of other settings
      if (options.denyList && options.denyList.length > 0) {
        pageDetections.push(...detectDenyListTerms(page, options.denyList));
      }
      if (useRegex) {
        pageDetections.push(...detectWithContext(page));
        pageDetections.push(...detectWithLayoutContext(page));
        pageDetections.push(...detectLabeledAddressSections(page));
        pageDetections.push(...detectHeaderRecipientBlocks(page));
        pageDetections.push(...detectStandaloneBlocks(page));
        const declarationTable = detectDeclarationTableRows(page);
        pageDetections.push(...declarationTable.detections);

        // Multi-pass detection: run patterns by priority (1=highest, 2=medium, 3=lowest)
        // with range locking to prevent lower-priority patterns from overlapping
        const domainBoosts = computeDomainBoosts(page.text);
        const lockedRanges: Array<{ start: number; end: number }> = [];

        const isRangeLocked = (start: number, end: number): boolean => {
          for (const locked of lockedRanges) {
            // Overlap: the new range intersects an already-locked range
            if (start < locked.end && end > locked.start) return true;
          }
          return false;
        };

        // Group patterns by priority
        const passPriorities: Array<1 | 2 | 3> = [1, 2, 3];
        const patternsByPriority = new Map<number, RegexPattern[]>();
        for (const rule of REGEX_PATTERNS) {
          const p = rule.priority ?? 2;
          if (!patternsByPriority.has(p)) patternsByPriority.set(p, []);
          patternsByPriority.get(p)!.push(rule);
        }

        for (const priority of passPriorities) {
          const patterns = patternsByPriority.get(priority);
          if (!patterns) continue;

          for (const regexRule of patterns) {
            const regex = new RegExp(regexRule.pattern.source, regexRule.pattern.flags);
            const matches = safeExec(regex, page.text);

            for (const match of matches) {
              const matchStart = match.index;
              const matchEnd = match.index + match[0].length;

              // Range locking: skip if this range is already claimed by a higher-priority pattern
              if (isRangeLocked(matchStart, matchEnd)) continue;

              // Context-gating: skip match if required keywords are not nearby
              if (regexRule.contextKeywords && regexRule.contextKeywords.length > 0) {
                const windowSize = regexRule.contextWindowChars ?? 200;
                const ctxStart = Math.max(0, matchStart - windowSize);
                const ctxEnd = Math.min(page.text.length, matchEnd + windowSize);
                const window = page.text.slice(ctxStart, ctxEnd).toLowerCase();
                const hasKeyword = regexRule.contextKeywords.some(kw => window.includes(kw.toLowerCase()));
                if (!hasKeyword) continue;
              }

              let confidence = regexRule.baseConfidence ?? 1;
              if (regexRule.validate) {
                const validated = regexRule.validate(match[0]);
                if (validated === null) {
                  if (regexRule.baseConfidence !== undefined) {
                    // Keep with base confidence
                  } else {
                    continue;
                  }
                } else if (validated === -1) {
                  // -1 means keep with base confidence (no adjustment)
                } else {
                  confidence = validated;
                }
              }

              // Proximity-based context adjustment
              confidence = adjustConfidence(
                regexRule.type, confidence, page.text, matchStart, matchEnd, domainBoosts,
              );

              const explainParts: string[] = [`Matched ${regexRule.type} regex pattern`];
              if (regexRule.validate) explainParts.push('checksum validated');
              if (regexRule.contextKeywords) explainParts.push(`context keyword found within ${regexRule.contextWindowChars ?? 200} chars`);
              explainParts.push(`priority ${regexRule.priority ?? 2}`);
              const regexExplain = explainParts.join(', ') + `. Confidence: ${confidence.toFixed(2)}`;

              pageDetections.push(
                mapMatchToDetection(page, regexRule.type, match[0], matchStart, matchEnd, 'regex', confidence, regexExplain),
              );

              // Lock this range so lower-priority patterns can't overlap
              lockedRanges.push({ start: matchStart, end: matchEnd });
            }
          }
        }
      }

      if (useNER) {
        try {
          if (useLocalNerService) {
            const localEntities = await this.detectViaLocalNerService(page.text, minConfidence);
            for (const entity of localEntities) {
              pageDetections.push(
                mapMatchToDetection(
                  page,
                  entity.type,
                  page.text.slice(entity.start, entity.end),
                  entity.start,
                  entity.end,
                  'ner',
                  entity.score,
                  `Identified by NER model (${nerModel}). Confidence: ${entity.score.toFixed(2)}`,
                ),
              );
            }
          } else {
            if (!this.model) {
              await this.initializeNER(nerModel);
            }

            if (this.model) {
              const nerTokens = await this.model(page.text);
              let searchCursor = 0;

              for (const token of nerTokens) {
                if (token.score < minConfidence) continue;
                const rawTag = token.entity_group ?? token.entity;
                const type = normalizeType(rawTag.split('-').pop() ?? '');
                if (!type) continue;

                const tokenText = (token.word ?? '').replace(/^##/g, '').trim();
                let start = token.start;
                let end = token.end;
                if (typeof start !== 'number' || typeof end !== 'number' || end <= start) {
                  if (!tokenText) continue;
                  const foundAt = page.text.toLowerCase().indexOf(tokenText.toLowerCase(), searchCursor);
                  if (foundAt < 0) continue;
                  start = foundAt;
                  end = foundAt + tokenText.length;
                }
                searchCursor = Math.max(searchCursor, end);

                // Filter out common non-PII words from NER ORG/MISC results
                const nerText = page.text.slice(start, end).trim();
                if (type === 'ID_NUMBER' && NON_PII_NER_ORG_WORDS.has(nerText.toLowerCase())) continue;

                pageDetections.push(
                  mapMatchToDetection(page, type, nerText, start, end, 'ner', token.score, `Identified by NER model (${nerModel}). Confidence: ${token.score.toFixed(2)}`),
                );
              }
            }
          }
        } catch (error) {
          this.lastNerError = error instanceof Error ? error.message : 'Unknown NER loading/inference error';
          if (requireNER) {
            throw error;
          }
        }
      }

      // Apply context scoring before aggregation
      const scoredDetections = applyContextScoring(pageDetections, page.text);
      debugDetectorLog(`Page ${page.page} raw detections`, pageDetections.map((detection) => ({
        type: detection.type,
        text: detection.text,
        source: detection.source,
        confidence: detection.confidence,
      })));
      debugDetectorLog(`Page ${page.page} scored detections`, scoredDetections.map((detection) => ({
        type: detection.type,
        text: detection.text,
        source: detection.source,
        confidence: detection.confidence,
      })));
      allDetections.push(...scoredDetections);
    }

    // Name propagation: confirmed PERSON names are searched across ALL pages
    const confirmedNames = new Set<string>();
    for (const d of allDetections) {
      if (d.type === 'PERSON' && d.confidence >= 0.85 && d.text.trim().length > 3) {
        confirmedNames.add(d.text.trim());
      }
    }
    for (const name of confirmedNames) {
      for (const page of pdf.pages) {
        const existsOnPage = allDetections.some(
          (d) => d.page === page.page && d.type === 'PERSON' && d.text.trim() === name,
        );
        if (existsOnPage) continue;

        let searchFrom = 0;
        while (true) {
          const idx = page.text.indexOf(name, searchFrom);
          if (idx < 0) break;
          allDetections.push(
            mapMatchToDetection(page, 'PERSON', name, idx, idx + name.length, 'context', 0.82),
          );
          searchFrom = idx + name.length;
        }
      }
    }

    const preFiltered = deduplicateDetections(allDetections);
    debugDetectorLog('After initial dedupe', preFiltered.map((detection) => ({
      page: detection.page,
      type: detection.type,
      text: detection.text,
      source: detection.source,
      confidence: detection.confidence,
    })));

    const droppedDuringFilter: Array<{ page: number; type: PiiType; text: string; reason: string; confidence: number; source: DetectionSource }> = [];
    const dropDetection = (detection: Detection, reason: string): false => {
      droppedDuringFilter.push({
        page: detection.page,
        type: detection.type,
        text: detection.text,
        reason,
        confidence: detection.confidence,
        source: detection.source,
      });
      return false;
    };

    const filtered = preFiltered.filter((detection) => {
      if (detection.text.trim().length <= 1) return dropDetection(detection, 'text_too_short');
      const pageText = pdf.pages[detection.page - 1]?.text ?? '';
      const page = pdf.pages[detection.page - 1];
      if (!page) return dropDetection(detection, 'missing_page');
      if (typeof detection.start === 'number' && typeof detection.end === 'number') {
        // High-confidence NER detections bypass the business context filter —
        // the NER model has already classified these as entities.
        const skipBusinessFilter =
          (detection.source === 'ner' && detection.confidence >= 0.85) ||
          (detection.source === 'regex' && detection.type === 'EMAIL');
        if (!skipBusinessFilter && ['PERSON', 'ADDRESS', 'EMAIL', 'PHONE'].includes(detection.type) && hasBusinessContext(pageText, detection.start, detection.end)) {
          if (detection.type === 'PERSON') {
            if (detection.source === 'context' && detection.confidence >= 0.95) {
              return true;
            }
            if (
              (!hasBusinessSectionLabelNearby(page, detection) && hasRecipientBlockGeometry(page, detection, 'PERSON')) ||
              hasPersonFieldContext(pageText, detection.start, detection.end) ||
              hasAdjacentRecipientBlock(pageText, detection.start, detection.end, 'PERSON')
            ) {
              // Keep recipient/person blocks even on business-heavy documents.
            } else {
              return dropDetection(detection, 'business_context_person_rejected');
            }
          } else if (detection.type === 'ADDRESS') {
            if (detection.source === 'context' && detection.confidence >= 0.95 && !hasBusinessAddressContext(pageText, detection.start, detection.end)) {
              return true;
            }
            if (hasBusinessAddressContext(pageText, detection.start, detection.end)) return dropDetection(detection, 'business_address_context_rejected');
            if (
              (!hasBusinessSectionLabelNearby(page, detection) && hasRecipientBlockGeometry(page, detection, 'ADDRESS')) ||
              hasAddressFieldContext(pageText, detection.start, detection.end) ||
              hasAdjacentRecipientBlock(pageText, detection.start, detection.end, 'ADDRESS')
            ) {
              // Keep recipient address blocks even on business-heavy documents.
            } else {
              return dropDetection(detection, 'business_context_address_rejected');
            }
          } else if (detection.type === 'PHONE') {
            if (!hasPhoneFieldContext(pageText, detection.start, detection.end)) return dropDetection(detection, 'business_context_phone_rejected');
            if (hasBusinessAddressContext(pageText, detection.start, detection.end)) return dropDetection(detection, 'business_address_context_phone_rejected');
          } else {
            return dropDetection(detection, 'business_context_email_rejected');
          }
        }
      }
      if (detection.type === 'PHONE') return isLikelyPhone(detection.text) || dropDetection(detection, 'phone_validation_failed');
      if (detection.type === 'EMAIL') return isLikelyEmail(detection.text) || dropDetection(detection, 'email_validation_failed');
      if (detection.type === 'IBAN') return isLikelyIban(detection.text) || dropDetection(detection, 'iban_validation_failed');
      if (detection.type === 'ID_NUMBER') {
        if (!isLikelyIdNumber(detection.text)) return dropDetection(detection, 'id_validation_failed');
      }
      if (detection.type === 'DATE_OF_BIRTH') {
        if (typeof detection.start !== 'number' || typeof detection.end !== 'number') return dropDetection(detection, 'dob_missing_offsets');
        if (!hasDobContext(pdf.pages[detection.page - 1]?.text ?? '', detection.start, detection.end)) return dropDetection(detection, 'dob_context_missing');
      }
      if (detection.type === 'ADDRESS') {
        if (detection.source === 'context') {
          if (!isLikelyAddressContextValue(detection.text)) return dropDetection(detection, 'address_context_value_failed');
          if (!isLikelyAddress(detection.text)) {
            if (typeof detection.start !== 'number' || typeof detection.end !== 'number') return dropDetection(detection, 'address_missing_offsets');
            return (
              hasAddressFieldContext(pageText, detection.start, detection.end) ||
              hasAdjacentRecipientBlock(pageText, detection.start, detection.end, 'ADDRESS')
            ) || dropDetection(detection, 'address_context_support_missing');
          }
          return true;
        }
        // NER-sourced locations: trust the model for proper noun place names
        if (detection.source === 'ner' && detection.confidence >= 0.85) {
          const word = detection.text.trim();
          if (word.length >= 2 && /^[A-ZÀ-ÖØ-Ý]/u.test(word) && !/\d/.test(word)) return true;
        }
        return isLikelyAddress(detection.text) || dropDetection(detection, 'address_validation_failed');
      }
      if (detection.type === 'PERSON') {
        if (detection.source === 'context') {
          if (!isLikelyPersonContextValue(detection.text)) return dropDetection(detection, 'person_context_value_failed');
          const normalized = detection.text.trim().replace(/\s+/g, ' ');
          const parts = normalized.split(' ');
          if (parts.length === 1) {
            if (typeof detection.start !== 'number' || typeof detection.end !== 'number') return dropDetection(detection, 'person_missing_offsets');
            return (
              hasPersonFieldContext(pageText, detection.start, detection.end) ||
              hasAdjacentRecipientBlock(pageText, detection.start, detection.end, 'PERSON')
            ) || dropDetection(detection, 'person_context_support_missing');
          }
          return true;
        }
        // NER-sourced names: trust the model for single-word names if they look like proper nouns
        if (detection.source === 'ner' && detection.confidence >= 0.85) {
          const word = detection.text.trim();
          if (word.length >= 2 && /^[A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ]+$/u.test(word)) return true;
        }
        return isLikelyPerson(detection.text) || dropDetection(detection, 'person_validation_failed');
      }
      return true;
    });
    debugDetectorLog('Dropped during filter', droppedDuringFilter);
    debugDetectorLog('After filter', filtered.map((detection) => ({
      page: detection.page,
      type: detection.type,
      text: detection.text,
      source: detection.source,
      confidence: detection.confidence,
    })));

    const nonPhone = filtered.filter((detection) => detection.type !== 'PHONE');

    const baseFiltered = filtered.filter((detection) => {
      if (detection.type !== 'PHONE') return true;
      if (typeof detection.start !== 'number' || typeof detection.end !== 'number') return true;
      const start = detection.start;
      const end = detection.end;

      const overlapsNonPhone = nonPhone.some((other) => {
        if (other.page !== detection.page) return false;
        if (typeof other.start !== 'number' || typeof other.end !== 'number') return false;
        return start < other.end && end > other.start;
      });

      return !overlapsNonPhone;
    });

    const resolved = resolvePersonOverAddress(baseFiltered);
    debugDetectorLog('Final resolved detections', resolved.map((detection) => ({
      page: detection.page,
      type: detection.type,
      text: detection.text,
      source: detection.source,
      confidence: detection.confidence,
    })));

    if (!aggressiveLineMode) {
      return filterByAllowList(deduplicateDetections(resolved), options.allowList);
    }

    const expanded: Detection[] = [];
    for (const page of pdf.pages) {
      const pageBase = resolved.filter((entry) => entry.page === page.page);
      expanded.push(...expandToLineDetections(page, pageBase));
    }

    return filterByAllowList(deduplicateDetections([...resolved, ...expanded], true), options.allowList);
  }
}
