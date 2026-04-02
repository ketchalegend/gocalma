/**
 * Compute Levenshtein edit distance between two strings.
 * Uses a single-row DP approach for O(min(m,n)) space.
 */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  if (a.length > b.length) {
    [a, b] = [b, a];
  }

  const aLen = a.length;
  const bLen = b.length;
  const row = new Uint16Array(aLen + 1);

  for (let i = 0; i <= aLen; i++) row[i] = i;

  for (let j = 1; j <= bLen; j++) {
    let prev = row[0];
    row[0] = j;
    for (let i = 1; i <= aLen; i++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const temp = row[i];
      row[i] = Math.min(
        row[i] + 1,
        row[i - 1] + 1,
        prev + cost,
      );
      prev = temp;
    }
  }

  return row[aLen];
}

function normalizeForFuzzy(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function adaptiveThreshold(length: number): number {
  if (length <= 4) return 1;
  if (length <= 8) return 1;
  return 2;
}

export interface FuzzyResult {
  matched: boolean;
  distance: number;
}

export function fuzzyMatch(
  candidate: string,
  target: string,
  maxDistance?: number,
): FuzzyResult {
  const normCandidate = normalizeForFuzzy(candidate);
  const normTarget = normalizeForFuzzy(target);

  const threshold = maxDistance ?? adaptiveThreshold(normTarget.length);
  const distance = levenshtein(normCandidate, normTarget);

  return {
    matched: distance <= threshold,
    distance,
  };
}
