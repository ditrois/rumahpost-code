/**
 * Greedy word-wrap into at most two lines of `maxChars`; the second line is
 * ellipsis-truncated on overflow. Single overlong words are hard-split.
 */
export function wrapTitle(title: string, maxChars: number): string[] {
  const words = title.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (!current) {
      // A single word longer than the line: hard-split it.
      lines.push(word.slice(0, maxChars));
      current = word.slice(maxChars);
      continue;
    }
    lines.push(current);
    current = word;
  }
  if (current) lines.push(current);

  if (lines.length <= 2) return lines;
  const second = lines[1]!;
  const truncated =
    second.length >= maxChars ? second.slice(0, maxChars - 1) : second;
  return [lines[0]!, `${truncated}…`];
}
