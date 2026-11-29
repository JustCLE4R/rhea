/**
 * Pure line deduplicator and prototype-safe frequency counter.
 */

export type KeepOrderMode = 'first' | 'last';

export interface DedupeOptions {
  caseSensitive: boolean;
  trimBeforeCompare: boolean;
  ignoreBlankLines: boolean;
  keepOrder: KeepOrderMode;
}

export const DEFAULT_DEDUPE_OPTIONS: DedupeOptions = {
  caseSensitive: true,
  trimBeforeCompare: true,
  ignoreBlankLines: true,
  keepOrder: 'first',
};

export const SAMPLE_LINES = `apple
banana
  apple  
cherry

Banana
banana
date
cherry`;

export interface LineFrequencyEntry {
  line: string;
  count: number;
}

export interface DedupeResult {
  output: string;
  totalInputLines: number;
  uniqueLines: number;
  duplicatesRemoved: number;
  frequencies: LineFrequencyEntry[];
  error: null;
}

export function deduplicateLines(
  input: string,
  options: DedupeOptions = DEFAULT_DEDUPE_OPTIONS,
): DedupeResult {
  if (input.length === 0) {
    return {
      output: '',
      totalInputLines: 0,
      uniqueLines: 0,
      duplicatesRemoved: 0,
      frequencies: [],
      error: null,
    };
  }

  const rawLines = input.replace(/\r\n?/g, '\n').split('\n');
  const filteredLines = options.ignoreBlankLines
    ? rawLines.filter((l) => l.trim().length > 0)
    : rawLines;

  const makeKey = (line: string): string => {
    const base = options.trimBeforeCompare ? line.trim() : line;
    return options.caseSensitive ? base : base.toLocaleLowerCase();
  };

  // Prototype-safe Map handles "__proto__" / "constructor" keys cleanly
  const freqMap = new Map<string, { display: string; count: number }>();
  for (const line of filteredLines) {
    const formatted = options.trimBeforeCompare ? line.trim() : line;
    const key = makeKey(line);
    const existing = freqMap.get(key);
    if (existing) {
      existing.count += 1;
      if (options.keepOrder === 'last') {
        existing.display = formatted;
      }
    } else {
      freqMap.set(key, { display: formatted, count: 1 });
    }
  }

  let kept: string[];
  if (options.keepOrder === 'first') {
    const seen = new Set<string>();
    kept = [];
    for (const line of filteredLines) {
      const key = makeKey(line);
      if (!seen.has(key)) {
        seen.add(key);
        kept.push(options.trimBeforeCompare ? line.trim() : line);
      }
    }
  } else {
    const seenFromEnd = new Set<string>();
    const reversed: string[] = [];
    for (let i = filteredLines.length - 1; i >= 0; i--) {
      const line = filteredLines[i];
      if (line === undefined) continue;
      const key = makeKey(line);
      if (!seenFromEnd.has(key)) {
        seenFromEnd.add(key);
        reversed.push(options.trimBeforeCompare ? line.trim() : line);
      }
    }
    kept = reversed.reverse();
  }

  const frequencies: LineFrequencyEntry[] = [...freqMap.values()]
    .map((entry) => ({ line: entry.display, count: entry.count }))
    .sort((a, b) => b.count - a.count || a.line.localeCompare(b.line));

  return {
    output: kept.join('\n'),
    totalInputLines: rawLines.length,
    uniqueLines: kept.length,
    duplicatesRemoved: Math.max(0, filteredLines.length - kept.length),
    frequencies,
    error: null,
  };
}
