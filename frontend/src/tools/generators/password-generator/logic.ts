import { z } from 'zod';

export const MIN_LENGTH = 8;
export const MAX_LENGTH = 128;
export const MIN_COUNT = 1;
export const MAX_COUNT = 20;

export const CHARSETS = {
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  // Shell/quote-friendly symbols: no quotes, backslash, backtick, or spaces.
  symbols: '!@#$%^&*()-_=+[]{};:,.<>?/~',
} as const;

export type CharsetKey = keyof typeof CHARSETS;

/** Characters that are easily confused with each other in many fonts. */
export const AMBIGUOUS_CHARACTERS = '0O1lI';

export const passwordOptionsSchema = z.object({
  length: z.number().int().min(MIN_LENGTH).max(MAX_LENGTH),
  uppercase: z.boolean(),
  lowercase: z.boolean(),
  numbers: z.boolean(),
  symbols: z.boolean(),
  excludeAmbiguous: z.boolean(),
});

export type PasswordOptions = z.infer<typeof passwordOptionsSchema>;

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  length: 20,
  uppercase: true,
  lowercase: true,
  numbers: true,
  symbols: true,
  excludeAmbiguous: false,
};

/** Fills the buffer with random 32-bit values. Injectable for deterministic tests. */
export type RandomSource = (buffer: Uint32Array<ArrayBuffer>) => void;

export const cryptoRandomSource: RandomSource = (buffer) => {
  crypto.getRandomValues(buffer);
};

const UINT32_RANGE = 0x1_0000_0000;

/**
 * Uniform random integer in [0, maxExclusive) using rejection sampling, so the
 * result has no modulo bias regardless of `maxExclusive`.
 */
export function randomInt(maxExclusive: number, source: RandomSource = cryptoRandomSource): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > UINT32_RANGE) {
    throw new RangeError(`maxExclusive must be an integer in [1, 2^32], got ${maxExclusive}`);
  }
  // Largest multiple of maxExclusive that fits in the 32-bit range.
  const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
  const buffer = new Uint32Array(1);
  for (;;) {
    source(buffer);
    const value = buffer[0] ?? 0;
    if (value < limit) return value % maxExclusive;
  }
}

/** Returns the enabled character sets (after removing ambiguous characters). */
export function getActiveCharsets(options: PasswordOptions): string[] {
  const keys: CharsetKey[] = ['uppercase', 'lowercase', 'numbers', 'symbols'];
  return keys
    .filter((key) => options[key])
    .map((key) =>
      options.excludeAmbiguous
        ? [...CHARSETS[key]].filter((char) => !AMBIGUOUS_CHARACTERS.includes(char)).join('')
        : CHARSETS[key],
    )
    .filter((set) => set.length > 0);
}

/** Number of distinct characters a password can be drawn from. */
export function getPoolSize(options: PasswordOptions): number {
  return new Set(getActiveCharsets(options).join('')).size;
}

/** Shannon entropy in bits for a uniformly random password: length × log2(pool). */
export function calculateEntropy(length: number, poolSize: number): number {
  if (length <= 0 || poolSize <= 1) return 0;
  return length * Math.log2(poolSize);
}

export type StrengthLabel = 'Very weak' | 'Weak' | 'Fair' | 'Strong' | 'Very strong';

export function getStrength(entropyBits: number): { label: StrengthLabel; score: 0 | 1 | 2 | 3 | 4 } {
  if (entropyBits < 30) return { label: 'Very weak', score: 0 };
  if (entropyBits < 45) return { label: 'Weak', score: 1 };
  if (entropyBits < 60) return { label: 'Fair', score: 2 };
  if (entropyBits < 80) return { label: 'Strong', score: 3 };
  return { label: 'Very strong', score: 4 };
}

function pick(chars: string, source: RandomSource): string {
  return chars[randomInt(chars.length, source)] ?? '';
}

/**
 * Generates one password. Guarantees at least one character from every enabled
 * set, then shuffles (Fisher–Yates) so guaranteed characters land anywhere.
 */
export function generatePassword(options: PasswordOptions, source: RandomSource = cryptoRandomSource): string {
  const sets = getActiveCharsets(options);
  if (sets.length === 0) throw new Error('Select at least one character set.');

  const pool = [...new Set(sets.join(''))].join('');
  const chars = sets.map((set) => pick(set, source));
  while (chars.length < options.length) chars.push(pick(pool, source));

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1, source);
    [chars[i], chars[j]] = [chars[j] ?? '', chars[i] ?? ''];
  }
  return chars.join('');
}

export interface GenerateResult {
  passwords: string[];
  error: string | null;
}

/** Validates options and generates `count` passwords. Never throws. */
export function generatePasswords(
  options: PasswordOptions,
  count: number,
  source: RandomSource = cryptoRandomSource,
): GenerateResult {
  const parsed = passwordOptionsSchema.safeParse(options);
  if (!parsed.success) {
    return { passwords: [], error: `Length must be a whole number between ${MIN_LENGTH} and ${MAX_LENGTH}.` };
  }
  if (!Number.isInteger(count) || count < MIN_COUNT || count > MAX_COUNT) {
    return { passwords: [], error: `Count must be between ${MIN_COUNT} and ${MAX_COUNT}.` };
  }
  if (getActiveCharsets(parsed.data).length === 0) {
    return { passwords: [], error: 'Select at least one character set.' };
  }
  return {
    passwords: Array.from({ length: count }, () => generatePassword(parsed.data, source)),
    error: null,
  };
}
