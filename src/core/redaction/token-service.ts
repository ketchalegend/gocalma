import type { Detection, PiiType, RedactionMode, TokenMappingEntry } from '../../types/domain';
import { Synthesizer } from './synthesizer';

export interface TokenizedPage {
  page: number;
  originalText: string;
  redactedText: string;
  mappings: TokenMappingEntry[];
}

const RANDOM_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Mask a value: random first char per word, rest asterisks. Does not leak real initials. */
function maskValue(text: string): string {
  return text
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 1) return '*';
      const randChar = RANDOM_LETTERS[Math.floor(Math.random() * RANDOM_LETTERS.length)];
      return randChar + '*'.repeat(word.length - 1);
    })
    .join(' ');
}

/** Replace text with # characters matching the original length */
function hashValue(text: string): string {
  return '#'.repeat(Math.max(text.length, 3));
}

export class TokenService {
  private counters = new Map<PiiType, number>();
  private synthesizer = new Synthesizer();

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
        return hashValue(detection.text);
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
