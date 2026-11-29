/**
 * Pure list sorting, cryptographic Fisher–Yates shuffling (rejection-sampled),
 * and prefix/suffix/quote-wrapping formatter.
 */

export type RandomSource = (buffer: Uint32Array<ArrayBuffer>) => void;

const defaultRandomSource: RandomSource = (buffer) => {
  crypto.getRandomValues(buffer);
};

export type ListSortMode =
  | 'az'
  | 'za'
  | 'natural-asc'
  | 'natural-desc'
  | 'length-asc'
  | 'length-desc'
  | 'reverse'
  | 'shuffle';

export type QuoteWrapMode = 'none' | 'single' | 'double';

export interface ListSorterOptions {
  mode: ListSortMode;
  caseSensitive: boolean;
  removeBlankLines: boolean;
  trimLines: boolean;
  prefix: string;
  suffix: string;
  quoteWrap: QuoteWrapMode;
}

export const DEFAULT_LIST_SORTER_OPTIONS: ListSorterOptions = {
  mode: 'natural-asc',
  caseSensitive: false,
  removeBlankLines: true,
  trimLines: true,
  prefix: '',
  suffix: '',
  quoteWrap: 'none',
};

export const SAMPLE_LIST = `file-10.png
file-2.png
file-1.png
alpha
zeta
beta-longer-name`;

/**
 * Unbiased integer in `[0, maxExclusive)` using 32-bit rejection sampling.
 */
export function randomIntUnbiased(maxExclusive: number, source: RandomSource = defaultRandomSource): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 1) return 0;
  const maxUint32PlusOne = 0x1_0000_0000;
  const limit = maxUint32PlusOne - (maxUint32PlusOne % maxExclusive);
  const buf = new Uint32Array(1);
  while (true) {
    source(buf);
    const val = buf[0] ?? 0;
    if (val < limit) {
      return val % maxExclusive;
    }
  }
}

export function shuffleArray<T>(
  items: readonly T[],
  source: RandomSource = defaultRandomSource,
): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomIntUnbiased(i + 1, source);
    const tmp = copy[i];
    const picked = copy[j];
    if (tmp !== undefined && picked !== undefined) {
      copy[i] = picked;
      copy[j] = tmp;
    }
  }
  return copy;
}

export function decorateLines(
  lines: readonly string[],
  options: Pick<ListSorterOptions, 'prefix' | 'suffix' | 'quoteWrap'>,
): string {
  return lines
    .map((line) => {
      let wrapped = line;
      if (options.quoteWrap === 'single') {
        wrapped = `'${wrapped.replace(/'/g, "\\'")}'`;
      } else if (options.quoteWrap === 'double') {
        wrapped = `"${wrapped.replace(/"/g, '\\"')}"`;
      }
      return `${options.prefix}${wrapped}${options.suffix}`;
    })
    .join('\n');
}

export function extractPreparedLines(
  input: string,
  options: Pick<ListSorterOptions, 'trimLines' | 'removeBlankLines'>,
): string[] {
  if (input.length === 0) return [];
  let lines = input.replace(/\r\n?/g, '\n').split('\n');
  if (options.trimLines) {
    lines = lines.map((l) => l.trim());
  }
  if (options.removeBlankLines) {
    lines = lines.filter((l) => l.trim().length > 0);
  }
  return lines;
}

export function processList(
  input: string,
  options: ListSorterOptions = DEFAULT_LIST_SORTER_OPTIONS,
  source: RandomSource = defaultRandomSource,
): { output: string; lineCount: number; error: null } {
  const lines = extractPreparedLines(input, options);
  if (lines.length === 0) {
    return { output: '', lineCount: 0, error: null };
  }

  let ordered: string[];

  if (options.mode === 'shuffle') {
    ordered = shuffleArray(lines, source);
  } else if (options.mode === 'reverse') {
    ordered = [...lines].reverse();
  } else if (options.mode === 'length-asc' || options.mode === 'length-desc') {
    const dir = options.mode === 'length-asc' ? 1 : -1;
    ordered = [...lines].sort(
      (a, b) => (Array.from(a).length - Array.from(b).length) * dir || a.localeCompare(b),
    );
  } else {
    const numeric = options.mode === 'natural-asc' || options.mode === 'natural-desc';
    const desc = options.mode === 'za' || options.mode === 'natural-desc';
    const collator = new Intl.Collator(undefined, {
      numeric,
      sensitivity: options.caseSensitive ? 'variant' : 'base',
      caseFirst: options.caseSensitive ? 'upper' : 'false',
    });
    ordered = [...lines].sort((a, b) => (desc ? collator.compare(b, a) : collator.compare(a, b)));
  }

  return {
    output: decorateLines(ordered, options),
    lineCount: ordered.length,
    error: null,
  };
}
