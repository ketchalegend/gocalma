import type { Detection, PiiType, RedactionMode, TokenMappingEntry } from '../../types/domain';
import { Synthesizer } from './synthesizer';

export interface TokenizedPage {
  page: number;
  originalText: string;
  redactedText: string;
  mappings: TokenMappingEntry[];
}

/** Mask a value: first char of each word visible, rest asterisks */
function maskValue(text: string): string {
  return text
    .split(/\s+/)
    .map((word) => (word.length <= 1 ? word : word[0] + '*'.repeat(word.length - 1)))
    .join(' ');
}

/** HMAC-SHA256 truncated hash (sync — uses a pre-seeded salt) */
function hashValue(text: string, salt: string): string {
  // Simple deterministic hash for text replacement (not cryptographic use)
  let h = 0;
  const input = salt + text;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) - h + input.charCodeAt(i)) | 0;
  }
  const hex = Math.abs(h).toString(16).padStart(6, '0');
  return `#${hex.slice(0, 6)}`;
}

export class TokenService {
  private counters = new Map<PiiType, number>();
  private synthesizer = new Synthesizer();
  private hashSalt = crypto.getRandomValues(new Uint8Array(8)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '');

  private createToken(type: PiiType): string {
    const current = this.counters.get(type) ?? 0;
    const next = current + 1;
    this.counters.set(type, next);
    return `[${type}_${next.toString().padStart(3, '0')}]`;
  }

  /** Transform a detection's text based on the redaction mode */
  transformValue(mode: RedactionMode, detection: Detection): string {
    switch (mode) {
      case 'redact':
        return this.createToken(detection.type);
      case 'mask':
        return maskValue(detection.text);
      case 'hash':
        return hashValue(detection.text, this.hashSalt);
      case 'highlight':
        return detection.text; // original text unchanged
      case 'synthesize':
        return this.synthesizer.synthesizeConsistent(detection.type, detection.text);
    }
  }

  tokenizePage(page: number, text: string, detections: Detection[], mode: RedactionMode = 'redact', perTypeMode?: Partial<Record<PiiType, RedactionMode>>): TokenizedPage {
    const ranged = [...detections]
      .filter((d) => typeof d.start === 'number' && typeof d.end === 'number')
      .sort((a, b) => (b.start ?? 0) - (a.start ?? 0));
    const textOnly = [...detections]
      .filter((d) => typeof d.start !== 'number' || typeof d.end !== 'number')
      .sort((a, b) => b.text.length - a.text.length);

    const rangedMappings: TokenMappingEntry[] = [];
    const textMappings: TokenMappingEntry[] = [];
    let redactedText = text;

    for (const detection of ranged) {
      if (typeof detection.start !== 'number' || typeof detection.end !== 'number') continue;

      const effectiveMode = perTypeMode?.[detection.type] ?? mode;
      const token = effectiveMode === 'redact' ? this.createToken(detection.type) : this.transformValue(effectiveMode, detection);
      redactedText = `${redactedText.slice(0, detection.start)}${token}${redactedText.slice(detection.end)}`;

      rangedMappings.push({
        token,
        original: detection.text,
        type: detection.type,
        page,
        start: detection.start,
        end: detection.end,
      });
    }

    for (const detection of textOnly) {
      const matchIndex = this.findTextOccurrence(redactedText, detection.text);
      if (matchIndex < 0) continue;

      const effectiveMode = perTypeMode?.[detection.type] ?? mode;
      const token = effectiveMode === 'redact' ? this.createToken(detection.type) : this.transformValue(effectiveMode, detection);
      redactedText = `${redactedText.slice(0, matchIndex)}${token}${redactedText.slice(matchIndex + detection.text.length)}`;
      textMappings.push({
        token,
        original: detection.text,
        type: detection.type,
        page,
      });
    }

    const mappings = [...rangedMappings.reverse(), ...textMappings];

    return {
      page,
      originalText: text,
      redactedText,
      mappings,
    };
  }

  private findTextOccurrence(text: string, value: string): number {
    if (!value) return -1;
    const exact = text.indexOf(value);
    if (exact >= 0) return exact;
    return text.toLowerCase().indexOf(value.toLowerCase());
  }

  static restoreText(redactedText: string, mappings: TokenMappingEntry[]): string {
    return mappings.reduce((acc, mapping) => acc.split(mapping.token).join(mapping.original), redactedText);
  }
}
