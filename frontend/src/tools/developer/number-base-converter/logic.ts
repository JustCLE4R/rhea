export type NumberBase = 'binary' | 'octal' | 'decimal' | 'hex';

export interface BaseDefinition {
  id: NumberBase;
  label: string;
  radix: 2 | 8 | 10 | 16;
  prefix: string;
  placeholder: string;
  hint: string;
}

export const BASES: readonly BaseDefinition[] = [
  {
    id: 'binary',
    label: 'Binary (base 2)',
    radix: 2,
    prefix: '0b',
    placeholder: 'e.g. 10101100 or 0b1010_1100',
    hint: 'Digits 0–1',
  },
  {
    id: 'octal',
    label: 'Octal (base 8)',
    radix: 8,
    prefix: '0o',
    placeholder: 'e.g. 755 or 0o755',
    hint: 'Digits 0–7',
  },
  {
    id: 'decimal',
    label: 'Decimal (base 10)',
    radix: 10,
    prefix: '',
    placeholder: 'e.g. 9007199254740993',
    hint: 'Digits 0–9',
  },
  {
    id: 'hex',
    label: 'Hexadecimal (base 16)',
    radix: 16,
    prefix: '0x',
    placeholder: 'e.g. DEADBEEFCAFEBABE or 0xFF',
    hint: 'Digits 0–9, A–F',
  },
];

export interface BaseFormatOptions {
  uppercaseHex: boolean;
  groupDigits: boolean;
  includePrefix: boolean;
}

export const DEFAULT_BASE_FORMAT_OPTIONS: BaseFormatOptions = {
  uppercaseHex: true,
  groupDigits: false,
  includePrefix: false,
};

export const MAX_INPUT_LENGTH = 4096;

/** Exceeds IEEE-754 Number.MAX_SAFE_INTEGER (2^53 - 1 = 9007199254740991) to demonstrate exact BigInt math. */
export const SAMPLE_DECIMAL = '9007199254740993';

export const SAMPLE_PRESETS: readonly { label: string; decimal: string }[] = [
  { label: '2^53 + 1 (beyond JS safe int)', decimal: '9007199254740993' },
  { label: 'UInt64 max (2^64 − 1)', decimal: '18446744073709551615' },
  { label: 'Int32 max (2^31 − 1)', decimal: '2147483647' },
  { label: '0xDEADBEEFCAFEBABE', decimal: '16045690984833335022' },
];

export interface ParseBaseResult {
  value: bigint | null;
  error: string | null;
}

export interface BitInfo {
  bitLength: number;
  byteLength: number;
  isNegative: boolean;
  exceedsSafeInteger: boolean;
}

const VALID_CHAR_TESTS: Record<NumberBase, RegExp> = {
  binary: /^[01]$/,
  octal: /^[0-7]$/,
  decimal: /^[0-9]$/,
  hex: /^[0-9a-fA-F]$/,
};

const ALLOWED_DESCRIPTIONS: Record<NumberBase, string> = {
  binary: 'binary accepts digits 0 and 1',
  octal: 'octal accepts digits 0–7',
  decimal: 'decimal accepts digits 0–9',
  hex: 'hexadecimal accepts digits 0–9 and A–F',
};

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

/**
 * Parses an integer string in the given base into a `bigint`.
 * Accepts optional `+`/`-` signs, matching radix prefixes (`0b`, `0o`, `0x`),
 * and digit separators (`_`, spaces, and `,` for decimal). Never throws.
 */
export function parseBaseInput(raw: string, base: NumberBase): ParseBaseResult {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: null, error: null };

  if (trimmed.length > MAX_INPUT_LENGTH) {
    return {
      value: null,
      error: `Input exceeds maximum length of ${MAX_INPUT_LENGTH} characters.`,
    };
  }

  let cursor = 0;
  let negative = false;
  if (trimmed[cursor] === '+' || trimmed[cursor] === '-') {
    negative = trimmed[cursor] === '-';
    cursor += 1;
  }

  // Allow whitespace between sign and prefix/digits.
  while (cursor < trimmed.length && trimmed[cursor] === ' ') cursor += 1;

  // Strip optional matching prefix (`0b`, `0o`, `0x`).
  const rest = trimmed.slice(cursor);
  if (base === 'binary' && /^0[bB]/.test(rest)) {
    cursor += 2;
  } else if (base === 'octal' && /^0[oO]/.test(rest)) {
    cursor += 2;
  } else if (base === 'hex' && /^0[xX]/.test(rest)) {
    cursor += 2;
  }

  const charTest = VALID_CHAR_TESTS[base];
  let digits = '';
  for (let i = cursor; i < trimmed.length; i += 1) {
    const ch = trimmed[i] as string;
    if (ch === '_' || ch === ' ') continue;
    if (base === 'decimal' && ch === ',') continue;
    if (!charTest.test(ch)) {
      return {
        value: null,
        error: `Invalid character '${ch}' at position ${i + 1} (${ALLOWED_DESCRIPTIONS[base]}).`,
      };
    }
    digits += ch;
  }

  if (digits === '') {
    return {
      value: null,
      error: `Enter at least one valid digit (${ALLOWED_DESCRIPTIONS[base]}).`,
    };
  }

  let parsed: bigint;
  switch (base) {
    case 'binary':
      parsed = BigInt(`0b${digits}`);
      break;
    case 'octal':
      parsed = BigInt(`0o${digits}`);
      break;
    case 'decimal':
      parsed = BigInt(digits);
      break;
    case 'hex':
      parsed = BigInt(`0x${digits}`);
      break;
  }

  const signed = negative && parsed !== 0n ? -parsed : parsed;
  return { value: signed, error: null };
}

function groupFromRight(digits: string, groupSize: number, separator: string): string {
  if (digits.length <= groupSize) return digits;
  const chunks: string[] = [];
  for (let i = digits.length; i > 0; i -= groupSize) {
    chunks.push(digits.slice(Math.max(0, i - groupSize), i));
  }
  return chunks.reverse().join(separator);
}

/** Formats a `bigint` in a target base with optional case, grouping, and prefix. */
export function formatBaseValue(
  value: bigint,
  base: NumberBase,
  options: BaseFormatOptions = DEFAULT_BASE_FORMAT_OPTIONS,
): string {
  const isNegative = value < 0n;
  const abs = isNegative ? -value : value;

  const radixMap: Record<NumberBase, number> = {
    binary: 2,
    octal: 8,
    decimal: 10,
    hex: 16,
  };
  let digits = abs.toString(radixMap[base]);
  if (base === 'hex' && options.uppercaseHex) {
    digits = digits.toUpperCase();
  }

  if (options.groupDigits) {
    if (base === 'binary') digits = groupFromRight(digits, 4, ' ');
    else if (base === 'octal') digits = groupFromRight(digits, 3, '_');
    else if (base === 'decimal') digits = groupFromRight(digits, 3, ',');
    else if (base === 'hex') digits = groupFromRight(digits, 4, '_');
  }

  const prefixMap: Record<NumberBase, string> = {
    binary: '0b',
    octal: '0o',
    decimal: '',
    hex: '0x',
  };
  const prefix = options.includePrefix ? prefixMap[base] : '';
  return `${isNegative ? '-' : ''}${prefix}${digits}`;
}

export function formatAllBases(
  value: bigint,
  options: BaseFormatOptions = DEFAULT_BASE_FORMAT_OPTIONS,
): Record<NumberBase, string> {
  return {
    binary: formatBaseValue(value, 'binary', options),
    octal: formatBaseValue(value, 'octal', options),
    decimal: formatBaseValue(value, 'decimal', options),
    hex: formatBaseValue(value, 'hex', options),
  };
}

export function getBitInfo(value: bigint): BitInfo {
  const isNegative = value < 0n;
  const abs = isNegative ? -value : value;
  const bitLength = abs === 0n ? 1 : abs.toString(2).length;
  return {
    bitLength,
    byteLength: Math.ceil(bitLength / 8),
    isNegative,
    exceedsSafeInteger: value > MAX_SAFE || value < MIN_SAFE,
  };
}
