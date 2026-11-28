export type RandomSource = (buffer: Uint32Array<ArrayBuffer>) => void;

export const cryptoRandomSource: RandomSource = (buffer) => {
  crypto.getRandomValues(buffer);
};

const UINT32_RANGE = 0x1_0000_0000;
export const MAX_ABS_BOUND = 1_000_000_000;

/** Unbiased uniform integer in [0, maxExclusive) using 32-bit or 53-bit rejection sampling. */
export function randomIntBelow(
  maxExclusive: number,
  source: RandomSource = cryptoRandomSource,
): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > Number.MAX_SAFE_INTEGER) {
    throw new RangeError(`maxExclusive must be a safe positive integer, got ${maxExclusive}`);
  }
  if (maxExclusive <= UINT32_RANGE) {
    const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
    const buf = new Uint32Array(1);
    for (;;) {
      source(buf);
      const val = buf[0] ?? 0;
      if (val < limit) return val % maxExclusive;
    }
  }
  // 53-bit unbiased rejection sampling for large ranges (> 2^32)
  const range53 = 0x20_0000_0000_0000; // 2^53
  const limit = range53 - (range53 % maxExclusive);
  const buf = new Uint32Array(2);
  for (;;) {
    source(buf);
    const high21 = (buf[0] ?? 0) & 0x1f_ffff;
    const low32 = buf[1] ?? 0;
    const val = high21 * UINT32_RANGE + low32;
    if (val < limit) return val % maxExclusive;
  }
}

export type SortOrder = 'none' | 'asc' | 'desc';

export interface IntegerRangeOptions {
  min: number;
  max: number;
  count: number;
  allowDuplicates: boolean;
  sortOrder: SortOrder;
}

export const DEFAULT_INT_OPTIONS: IntegerRangeOptions = {
  min: 1,
  max: 100,
  count: 10,
  allowDuplicates: true,
  sortOrder: 'none',
};

export interface IntegerRangeResult {
  numbers: number[];
  error: string | null;
}

/**
 * Generates uniform random integers in [min, max]. Uses Robert Floyd's O(count)
 * unique sampling algorithm when `allowDuplicates` is false, so huge ranges work instantly.
 */
export function generateRandomIntegers(
  options: IntegerRangeOptions,
  source: RandomSource = cryptoRandomSource,
): IntegerRangeResult {
  const { min, max, count, allowDuplicates, sortOrder } = options;
  if (!Number.isInteger(min) || !Number.isInteger(max)) {
    return { numbers: [], error: 'Minimum and maximum must be whole numbers.' };
  }
  if (Math.abs(min) > MAX_ABS_BOUND || Math.abs(max) > MAX_ABS_BOUND) {
    return {
      numbers: [],
      error: `Bounds must be between -${MAX_ABS_BOUND.toLocaleString()} and ${MAX_ABS_BOUND.toLocaleString()}.`,
    };
  }
  if (min > max) {
    return { numbers: [], error: 'Minimum must be less than or equal to maximum.' };
  }
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    return { numbers: [], error: 'Count must be between 1 and 100.' };
  }

  const span = max - min + 1;
  if (!allowDuplicates && count > span) {
    return {
      numbers: [],
      error: `Cannot draw ${count} unique numbers from a range of ${span} (${min} to ${max}).`,
    };
  }

  let numbers: number[];
  if (allowDuplicates) {
    numbers = Array.from({ length: count }, () => min + randomIntBelow(span, source));
  } else {
    // Floyd's algorithm for uniform subset without replacement, followed by Fisher–Yates shuffle.
    const selected = new Set<number>();
    for (let j = span - count; j < span; j += 1) {
      const t = randomIntBelow(j + 1, source);
      selected.add(selected.has(min + t) ? min + j : min + t);
    }
    numbers = [...selected];
    for (let i = numbers.length - 1; i > 0; i -= 1) {
      const k = randomIntBelow(i + 1, source);
      [numbers[i], numbers[k]] = [numbers[k] ?? 0, numbers[i] ?? 0];
    }
  }

  if (sortOrder === 'asc') numbers.sort((a, b) => a - b);
  else if (sortOrder === 'desc') numbers.sort((a, b) => b - a);

  return { numbers, error: null };
}

export type StringPreset = 'hex' | 'base64url' | 'alphanumeric' | 'numeric' | 'custom';

export const STRING_PRESET_CHARSETS: Record<Exclude<StringPreset, 'custom'>, string> = {
  hex: '0123456789abcdef',
  base64url: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_',
  alphanumeric: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
  numeric: '0123456789',
};

export interface RandomStringOptions {
  preset: StringPreset;
  length: number;
  count: number;
  customCharset: string;
}

export const DEFAULT_STRING_OPTIONS: RandomStringOptions = {
  preset: 'base64url',
  length: 32,
  count: 5,
  customCharset: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
};

export interface RandomStringResult {
  strings: string[];
  error: string | null;
}

export function generateRandomStrings(
  options: RandomStringOptions,
  source: RandomSource = cryptoRandomSource,
): RandomStringResult {
  if (!Number.isInteger(options.length) || options.length < 1 || options.length > 256) {
    return { strings: [], error: 'Length must be between 1 and 256.' };
  }
  if (!Number.isInteger(options.count) || options.count < 1 || options.count > 50) {
    return { strings: [], error: 'Count must be between 1 and 50.' };
  }

  const rawPool =
    options.preset === 'custom' ? options.customCharset : STRING_PRESET_CHARSETS[options.preset];
  const pool = [...new Set([...rawPool])];
  if (pool.length < 2) {
    return { strings: [], error: 'Character set must contain at least 2 distinct characters.' };
  }

  const strings = Array.from({ length: options.count }, () =>
    Array.from({ length: options.length }, () => pool[randomIntBelow(pool.length, source)] ?? '').join(
      '',
    ),
  );

  return { strings, error: null };
}

export type CoinSide = 'Heads' | 'Tails';
export const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100] as const;
export type DiceSides = (typeof DICE_SIDES)[number];

export interface CoinFlipResult {
  flips: CoinSide[];
  heads: number;
  tails: number;
}

export function flipCoins(count: number, source: RandomSource = cryptoRandomSource): CoinFlipResult {
  const safeCount = Math.min(50, Math.max(1, Math.trunc(count)));
  const flips: CoinSide[] = Array.from({ length: safeCount }, () =>
    randomIntBelow(2, source) === 0 ? 'Heads' : 'Tails',
  );
  const heads = flips.filter((f) => f === 'Heads').length;
  return { flips, heads, tails: safeCount - heads };
}

export interface DiceRollResult {
  rolls: number[];
  total: number;
  min: number;
  max: number;
}

export function rollDice(
  diceCount: number,
  sides: DiceSides,
  source: RandomSource = cryptoRandomSource,
): DiceRollResult {
  const safeCount = Math.min(20, Math.max(1, Math.trunc(diceCount)));
  const rolls = Array.from({ length: safeCount }, () => 1 + randomIntBelow(sides, source));
  const total = rolls.reduce((sum, val) => sum + val, 0);
  return {
    rolls,
    total,
    min: Math.min(...rolls),
    max: Math.max(...rolls),
  };
}
