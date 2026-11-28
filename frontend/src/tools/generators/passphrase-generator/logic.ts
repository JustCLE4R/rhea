import { z } from 'zod';
import { WORDLIST } from './wordlist';

export const MIN_WORDS = 3;
export const MAX_WORDS = 10;
export const MIN_COUNT = 1;
export const MAX_COUNT = 20;

export type SeparatorKey = 'hyphen' | 'underscore' | 'space' | 'dot' | 'none';
export type CapitalizationMode = 'lowercase' | 'capitalize' | 'uppercase' | 'random';

export const SEPARATORS: Record<SeparatorKey, string> = {
  hyphen: '-',
  underscore: '_',
  space: ' ',
  dot: '.',
  none: '',
};

export const SEPARATOR_OPTIONS: readonly { value: SeparatorKey; label: string }[] = [
  { value: 'hyphen', label: 'Hyphen (-)' },
  { value: 'underscore', label: 'Underscore (_)' },
  { value: 'space', label: 'Space ( )' },
  { value: 'dot', label: 'Period (.)' },
  { value: 'none', label: 'None' },
];

export const CAPITALIZATION_OPTIONS: readonly { value: CapitalizationMode; label: string }[] = [
  { value: 'lowercase', label: 'lowercase' },
  { value: 'capitalize', label: 'Title Case' },
  { value: 'uppercase', label: 'UPPERCASE' },
  { value: 'random', label: 'Random per word' },
];

export const passphraseOptionsSchema = z.object({
  wordCount: z.number().int().min(MIN_WORDS).max(MAX_WORDS),
  separator: z.enum(['hyphen', 'underscore', 'space', 'dot', 'none']),
  capitalization: z.enum(['lowercase', 'capitalize', 'uppercase', 'random']),
  includeNumber: z.boolean(),
});

export type PassphraseOptions = z.infer<typeof passphraseOptionsSchema>;

export const DEFAULT_PASSPHRASE_OPTIONS: PassphraseOptions = {
  wordCount: 5,
  separator: 'hyphen',
  capitalization: 'lowercase',
  includeNumber: false,
};

/** Fills the buffer with random 32-bit values. Injectable for deterministic tests. */
export type RandomSource = (buffer: Uint32Array<ArrayBuffer>) => void;

export const cryptoRandomSource: RandomSource = (buffer) => {
  crypto.getRandomValues(buffer);
};

const UINT32_RANGE = 0x1_0000_0000;

/** Unbiased uniform integer in [0, maxExclusive) via rejection sampling. */
export function randomInt(maxExclusive: number, source: RandomSource = cryptoRandomSource): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > UINT32_RANGE) {
    throw new RangeError(`maxExclusive must be an integer in [1, 2^32], got ${maxExclusive}`);
  }
  const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
  const buffer = new Uint32Array(1);
  for (;;) {
    source(buffer);
    const value = buffer[0] ?? 0;
    if (value < limit) return value % maxExclusive;
  }
}

function applyCapitalization(
  word: string,
  mode: CapitalizationMode,
  source: RandomSource,
): string {
  switch (mode) {
    case 'lowercase':
      return word.toLowerCase();
    case 'uppercase':
      return word.toUpperCase();
    case 'capitalize':
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    case 'random':
      return randomInt(2, source) === 1 ? word.toUpperCase() : word.toLowerCase();
  }
}

export type StrengthLabel = 'Very weak' | 'Weak' | 'Fair' | 'Strong' | 'Very strong';

export function calculatePassphraseEntropy(
  options: PassphraseOptions,
  wordlistSize: number = WORDLIST.length,
): number {
  if (options.wordCount <= 0 || wordlistSize <= 1) return 0;
  let bits = options.wordCount * Math.log2(wordlistSize);
  if (options.capitalization === 'random') {
    bits += options.wordCount; // 1 extra coin-flip bit per word
  }
  if (options.includeNumber) {
    bits += Math.log2(100); // uniform 0–99 numeric suffix (~6.64 bits)
  }
  return bits;
}

export function getPassphraseStrength(entropyBits: number): {
  label: StrengthLabel;
  score: 0 | 1 | 2 | 3 | 4;
} {
  if (entropyBits < 35) return { label: 'Very weak', score: 0 };
  if (entropyBits < 48) return { label: 'Weak', score: 1 };
  if (entropyBits < 60) return { label: 'Fair', score: 2 };
  if (entropyBits < 75) return { label: 'Strong', score: 3 };
  return { label: 'Very strong', score: 4 };
}

export function generatePassphrase(
  options: PassphraseOptions,
  source: RandomSource = cryptoRandomSource,
  words: readonly string[] = WORDLIST,
): string {
  const chosen: string[] = [];
  for (let i = 0; i < options.wordCount; i += 1) {
    const rawWord = words[randomInt(words.length, source)] ?? 'word';
    chosen.push(applyCapitalization(rawWord, options.capitalization, source));
  }
  const sep = SEPARATORS[options.separator];
  const base = chosen.join(sep);
  if (!options.includeNumber) return base;
  const suffix = String(randomInt(100, source)).padStart(2, '0');
  return `${base}${sep}${suffix}`;
}

export interface PassphraseBatchResult {
  passphrases: string[];
  error: string | null;
}

/** Validates options and generates `count` passphrases. Never throws. */
export function generatePassphrases(
  options: PassphraseOptions,
  count: number,
  source: RandomSource = cryptoRandomSource,
): PassphraseBatchResult {
  const parsed = passphraseOptionsSchema.safeParse(options);
  if (!parsed.success) {
    return {
      passphrases: [],
      error: `Word count must be a whole number between ${MIN_WORDS} and ${MAX_WORDS}.`,
    };
  }
  if (!Number.isInteger(count) || count < MIN_COUNT || count > MAX_COUNT) {
    return {
      passphrases: [],
      error: `Count must be a whole number between ${MIN_COUNT} and ${MAX_COUNT}.`,
    };
  }
  return {
    passphrases: Array.from({ length: count }, () => generatePassphrase(parsed.data, source)),
    error: null,
  };
}
