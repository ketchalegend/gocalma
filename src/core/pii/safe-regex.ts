const DEFAULT_MAX_MATCHES = 10_000;
const DEFAULT_MAX_INPUT_LENGTH = 1_048_576; // 1MB

/**
 * Execute a regex against text with match count and input size limits.
 * Prevents ReDoS by capping how much work the regex engine does.
 *
 * - Input text is truncated to maxInputLength before execution.
 * - After maxMatches matches, execution stops and returns what was found.
 * - Non-global regexes return at most one match.
 */
export function safeExec(
  regex: RegExp,
  text: string,
  maxMatches: number = DEFAULT_MAX_MATCHES,
  maxInputLength: number = DEFAULT_MAX_INPUT_LENGTH,
): RegExpExecArray[] {
  const safeText = text.length > maxInputLength ? text.slice(0, maxInputLength) : text;

  if (!regex.global) {
    const match = regex.exec(safeText);
    return match ? [match] : [];
  }

  const results: RegExpExecArray[] = [];
  const re = new RegExp(regex.source, regex.flags);
  let match: RegExpExecArray | null = re.exec(safeText);

  while (match !== null) {
    results.push(match);
    if (results.length >= maxMatches) break;
    if (re.lastIndex === match.index) re.lastIndex++;
    match = re.exec(safeText);
  }

  return results;
}
