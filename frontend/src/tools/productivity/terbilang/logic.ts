/**
 * Numbers to words in Indonesian ("terbilang") and English (short scale), with currency word,
 * decimals read digit by digit, negatives and three letter cases. Works on decimal strings with
 * BigInt, so large numbers never lose digits.
 */

export type TerbilangLanguage = 'id' | 'en';
export type LetterCase = 'lower' | 'title' | 'upper';
export type NumberFormat = 'auto' | 'id' | 'en';
export type CurrencyId = 'none' | 'rupiah' | 'dollar' | 'euro' | 'custom';

/** Up to 999 quadrillion: 18 digits. */
export const MAX_INTEGER_DIGITS = 18;
export const MAX_DECIMAL_DIGITS = 20;
export const MAX_INPUT_LENGTH = 80;

export const MAX_VALUE_LABEL = '999.999.999.999.999.999 (999 quadrillion)';

const ID_UNITS = [
  'nol',
  'satu',
  'dua',
  'tiga',
  'empat',
  'lima',
  'enam',
  'tujuh',
  'delapan',
  'sembilan',
] as const;
const ID_SCALES = ['', 'ribu', 'juta', 'miliar', 'triliun', 'kuadriliun'] as const;

const EN_UNITS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
] as const;
const EN_TENS = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
] as const;
const EN_SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'] as const;

const CURRENCIES: Record<
  Exclude<CurrencyId, 'none' | 'custom'>,
  { id: [string, string]; en: [string, string] }
> = {
  rupiah: { id: ['rupiah', 'rupiah'], en: ['rupiah', 'rupiah'] },
  dollar: { id: ['dolar', 'dolar'], en: ['dollar', 'dollars'] },
  euro: { id: ['euro', 'euro'], en: ['euro', 'euros'] },
};

export const CURRENCY_LABELS: Record<CurrencyId, string> = {
  none: 'No currency',
  rupiah: 'Rupiah',
  dollar: 'Dollar',
  euro: 'Euro',
  custom: 'Custom word…',
};

// ── Parsing ──────────────────────────────────────────────────────────────────

export interface ParsedNumber {
  negative: boolean;
  /** Digits without leading zeros ("0" for none). */
  integer: string;
  /** Digits after the decimal separator, possibly empty. */
  fraction: string;
  /** Which separator style was read. */
  reading: 'plain' | 'id' | 'en';
  /** True when the same text could also mean something else. */
  ambiguous: boolean;
  /** A one-line, plain description of how the input was read. */
  explanation: string;
}

export type ParseResult =
  | { ok: true; value: ParsedNumber }
  | { ok: false; error: string | null };

const GROUPED = /^\d{1,3}(?:SEP\d{3})+$/;

function isGrouped(part: string, sep: string): boolean {
  const escaped = sep === '.' ? '\\.' : sep;
  return new RegExp(GROUPED.source.replace(/SEP/g, escaped)).test(part);
}

function stripLeadingZeros(digits: string): string {
  const s = digits.replace(/^0+/, '');
  return s === '' ? '0' : s;
}

const REJECT_FORMAT = (): ParseResult => ({
  ok: false,
  error:
    'This number is not written in a way I can read. Use digits with dots or commas, like 1.250.000,50 or 1,250,000.50.',
});

/**
 * Reads a number typed the Indonesian way (`1.250.000,50`), the English way (`1,250,000.50`) or
 * plain (`1250000.5`). A lone `1.250` is read as Indonesian (one thousand two hundred fifty) and
 * flagged as ambiguous; the `format` option forces one reading.
 */
export function parseNumberInput(raw: string, format: NumberFormat = 'auto'): ParseResult {
  if (raw.length > MAX_INPUT_LENGTH) {
    return { ok: false, error: `Input is longer than ${MAX_INPUT_LENGTH} characters.` };
  }
  let s = raw.trim();
  if (s === '') return { ok: false, error: null };

  let negative = false;
  const sign = /^[-−–+]/.exec(s);
  if (sign) {
    negative = sign[0] !== '+';
    s = s.slice(1).trim();
  }
  // Currency marks in front are ignored: "Rp 1.000", "$5".
  s = s.replace(/^(?:rp\.?|idr|usd|eur|[$€])\s*/i, '');
  if (/^[-−–+]/.test(s)) return REJECT_FORMAT();
  s = s.replace(/[\s_]/g, '');
  if (s === '') return { ok: false, error: null };
  if (!/^[\d.,]+$/.test(s)) {
    return {
      ok: false,
      error: 'Only digits, dots and commas can be read (plus a leading minus or Rp).',
    };
  }
  if (!/\d/.test(s)) return REJECT_FORMAT();
  if (/[.,]$/.test(s)) return REJECT_FORMAT();
  if (/[.,]{2}/.test(s)) return REJECT_FORMAT();

  const dots = s.split('.').length - 1;
  const commas = s.split(',').length - 1;

  const done = (
    intPart: string,
    frac: string,
    reading: ParsedNumber['reading'],
    ambiguous: boolean,
    explanation: string,
  ): ParseResult => {
    if (frac.length > MAX_DECIMAL_DIGITS) {
      return { ok: false, error: `At most ${MAX_DECIMAL_DIGITS} decimal digits are supported.` };
    }
    const integer = stripLeadingZeros(intPart);
    if (integer.length > MAX_INTEGER_DIGITS) {
      return {
        ok: false,
        error: `Numbers above ${MAX_VALUE_LABEL} are not supported.`,
      };
    }
    const isZero = integer === '0' && /^0*$/.test(frac);
    return {
      ok: true,
      value: {
        negative: negative && !isZero,
        integer,
        fraction: frac,
        reading,
        ambiguous,
        explanation,
      },
    };
  };

  const ID_NOTE = 'Read in Indonesian format: dot = thousands, comma = decimal.';
  const EN_NOTE = 'Read in English format: comma = thousands, dot = decimal.';

  // Forced formats.
  if (format === 'id' || format === 'en') {
    const group = format === 'id' ? '.' : ',';
    const dec = format === 'id' ? ',' : '.';
    const parts = s.split(dec);
    if (parts.length > 2) return REJECT_FORMAT();
    const intRaw = parts[0] ?? '';
    const frac = parts[1] ?? '';
    if (frac.includes(group)) return REJECT_FORMAT();
    let intDigits: string;
    if (intRaw.includes(group)) {
      if (!isGrouped(intRaw, group)) return REJECT_FORMAT();
      intDigits = intRaw.split(group).join('');
    } else {
      intDigits = intRaw;
    }
    if (intDigits === '' && frac === '') return REJECT_FORMAT();
    return done(intDigits === '' ? '0' : intDigits, frac, format, false, format === 'id' ? ID_NOTE : EN_NOTE);
  }

  // Automatic.
  if (dots === 0 && commas === 0) {
    return done(s, '', 'plain', false, 'Plain digits.');
  }

  if (dots > 0 && commas > 0) {
    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    const decSep = lastDot > lastComma ? '.' : ',';
    const grpSep = decSep === '.' ? ',' : '.';
    const idx = s.lastIndexOf(decSep);
    const intRaw = s.slice(0, idx);
    const frac = s.slice(idx + 1);
    if (frac.includes(grpSep) || intRaw.includes(decSep) || !isGrouped(intRaw, grpSep)) {
      return REJECT_FORMAT();
    }
    return done(
      intRaw.split(grpSep).join(''),
      frac,
      decSep === ',' ? 'id' : 'en',
      false,
      decSep === ',' ? ID_NOTE : EN_NOTE,
    );
  }

  // One kind of separator only.
  const sep = dots > 0 ? '.' : ',';
  const count = dots > 0 ? dots : commas;
  const style: 'id' | 'en' = sep === '.' ? 'id' : 'en';
  const note = style === 'id' ? ID_NOTE : EN_NOTE;
  const parts = s.split(sep);
  const first = parts[0] ?? '';
  const last = parts[parts.length - 1] ?? '';

  if (count > 1) {
    if (!isGrouped(s, sep)) return REJECT_FORMAT();
    return done(parts.join(''), '', style, false, note);
  }

  // Exactly one separator.
  if (last.length === 3 && first.length >= 1 && first.length <= 3 && first !== '0') {
    // "1.250" / "1,250": a thousands group. Read as Indonesian for the dot (D67).
    const alt =
      sep === '.'
        ? 'Could also mean 1.250 as a decimal; choose English format to read it that way.'
        : 'Could also mean 1,250 as an Indonesian decimal; choose Indonesian format to read it that way.';
    return done(first + last, '', style, true, `${note} ${alt}`);
  }
  // Anything else with one separator is a decimal mark.
  const decStyle: 'id' | 'en' = sep === ',' ? 'id' : 'en';
  return done(
    first === '' ? '0' : first,
    last,
    decStyle,
    false,
    decStyle === 'id' ? ID_NOTE : EN_NOTE,
  );
}

// ── Words ────────────────────────────────────────────────────────────────────

function idBelowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const out: string[] = [];
  if (h === 1) out.push('seratus');
  else if (h > 1) out.push(`${ID_UNITS[h]} ratus`);
  if (r > 0) {
    if (r < 10) out.push(ID_UNITS[r] ?? '');
    else if (r === 10) out.push('sepuluh');
    else if (r === 11) out.push('sebelas');
    else if (r < 20) out.push(`${ID_UNITS[r - 10]} belas`);
    else {
      const t = Math.floor(r / 10);
      const u = r % 10;
      out.push(`${ID_UNITS[t]} puluh`);
      if (u > 0) out.push(ID_UNITS[u] ?? '');
    }
  }
  return out.join(' ');
}

function enBelowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const out: string[] = [];
  if (h > 0) out.push(`${EN_UNITS[h]} hundred`);
  if (r > 0) {
    if (r < 20) out.push(EN_UNITS[r] ?? '');
    else {
      const t = EN_TENS[Math.floor(r / 10)] ?? '';
      const u = r % 10;
      out.push(u > 0 ? `${t}-${EN_UNITS[u]}` : t);
    }
  }
  return out.join(' ');
}

/** The integer part in words; `digits` has no leading zeros and at most 18 digits. */
export function integerToWords(digits: string, language: TerbilangLanguage): string {
  const clean = stripLeadingZeros(digits);
  if (!/^\d+$/.test(clean) || clean.length > MAX_INTEGER_DIGITS) return '';
  if (clean === '0') return language === 'id' ? 'nol' : 'zero';

  const groups: number[] = [];
  for (let end = clean.length; end > 0; end -= 3) {
    groups.push(Number(clean.slice(Math.max(0, end - 3), end)));
  }
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i] ?? 0;
    if (g === 0) continue;
    if (language === 'id') {
      if (i === 1 && g === 1) parts.push('seribu');
      else parts.push(i === 0 ? idBelowThousand(g) : `${idBelowThousand(g)} ${ID_SCALES[i]}`);
    } else {
      parts.push(i === 0 ? enBelowThousand(g) : `${enBelowThousand(g)} ${EN_SCALES[i]}`);
    }
  }
  return parts.join(' ');
}

function digitWords(fraction: string, language: TerbilangLanguage): string {
  return [...fraction]
    .map((d) => (language === 'id' ? ID_UNITS[Number(d)] : EN_UNITS[Number(d)]) ?? '')
    .join(' ');
}

export function applyLetterCase(text: string, letterCase: LetterCase): string {
  if (letterCase === 'upper') return text.toUpperCase();
  if (letterCase === 'lower') return text;
  return text.replace(/(^|[\s-])(\p{L})/gu, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
}

export interface TerbilangOptions {
  language: TerbilangLanguage;
  letterCase: LetterCase;
  format: NumberFormat;
  currency: CurrencyId;
  /** Used when `currency` is `custom`. */
  customCurrency: string;
}

export const DEFAULT_OPTIONS: TerbilangOptions = {
  language: 'id',
  letterCase: 'lower',
  format: 'auto',
  currency: 'rupiah',
  customCurrency: '',
};

export type TerbilangResult =
  | { ok: true; words: string; parsed: ParsedNumber }
  | { ok: false; error: string | null };

function currencyWord(options: TerbilangOptions, singular: boolean): string {
  if (options.currency === 'none') return '';
  if (options.currency === 'custom') return options.customCurrency.trim().slice(0, 40);
  const pair = CURRENCIES[options.currency][options.language];
  return singular ? pair[0] : pair[1];
}

export function numberToWords(
  raw: string,
  options: TerbilangOptions = DEFAULT_OPTIONS,
): TerbilangResult {
  const parsed = parseNumberInput(raw, options.format);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const { value } = parsed;
  const lang = options.language;

  const pieces: string[] = [];
  if (value.negative) pieces.push(lang === 'id' ? 'minus' : 'negative');
  pieces.push(integerToWords(value.integer, lang));
  if (value.fraction !== '') {
    pieces.push(lang === 'id' ? 'koma' : 'point', digitWords(value.fraction, lang));
  }
  const singular = value.integer === '1' && value.fraction === '' && !value.negative;
  const cur = currencyWord(options, singular);
  if (cur) pieces.push(cur);

  return {
    ok: true,
    words: applyLetterCase(pieces.join(' '), options.letterCase),
    parsed: value,
  };
}
