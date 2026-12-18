import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OPTIONS,
  MAX_DECIMAL_DIGITS,
  applyLetterCase,
  integerToWords,
  numberToWords,
  parseNumberInput,
  type TerbilangOptions,
} from './logic';

const ID: TerbilangOptions = { ...DEFAULT_OPTIONS, language: 'id', currency: 'none' };
const EN: TerbilangOptions = { ...DEFAULT_OPTIONS, language: 'en', currency: 'none' };

function words(raw: string, options: TerbilangOptions): string {
  const r = numberToWords(raw, options);
  if (!r.ok) throw new Error(`"${raw}" failed: ${r.error}`);
  return r.words;
}

describe('Indonesian words', () => {
  it.each([
    ['0', 'nol'],
    ['1', 'satu'],
    ['9', 'sembilan'],
    ['10', 'sepuluh'],
    ['11', 'sebelas'],
    ['12', 'dua belas'],
    ['15', 'lima belas'],
    ['19', 'sembilan belas'],
    ['20', 'dua puluh'],
    ['21', 'dua puluh satu'],
    ['99', 'sembilan puluh sembilan'],
    ['100', 'seratus'],
    ['101', 'seratus satu'],
    ['111', 'seratus sebelas'],
    ['119', 'seratus sembilan belas'],
    ['200', 'dua ratus'],
    ['999', 'sembilan ratus sembilan puluh sembilan'],
    ['1000', 'seribu'],
    ['1001', 'seribu satu'],
    ['1100', 'seribu seratus'],
    ['2000', 'dua ribu'],
    ['11000', 'sebelas ribu'],
    ['100000', 'seratus ribu'],
    ['101000', 'seratus satu ribu'],
    ['1000000', 'satu juta'],
    ['1001000', 'satu juta seribu'],
    ['1250000', 'satu juta dua ratus lima puluh ribu'],
    ['1000000000', 'satu miliar'],
    ['1000000000000', 'satu triliun'],
    ['1000000000000000', 'satu kuadriliun'],
    ['2000000000000000', 'dua kuadriliun'],
    [
      '999999999999999999',
      'sembilan ratus sembilan puluh sembilan kuadriliun sembilan ratus sembilan puluh sembilan triliun sembilan ratus sembilan puluh sembilan miliar sembilan ratus sembilan puluh sembilan juta sembilan ratus sembilan puluh sembilan ribu sembilan ratus sembilan puluh sembilan',
    ],
  ])('%s → %s', (n, expected) => {
    expect(words(n, ID)).toBe(expected);
  });

  it('never says "sejuta" or "satu ribu" or "satu ratus"', () => {
    for (const n of ['1000000', '1000', '100', '1100000', '1100', '1000000000']) {
      const w = words(n, ID);
      expect(w).not.toMatch(/\bsejuta\b|\bsatu ribu\b|\bsatu ratus\b|\bsatu belas\b|\bsatu puluh\b/);
    }
  });
});

describe('English words', () => {
  it.each([
    ['0', 'zero'],
    ['1', 'one'],
    ['11', 'eleven'],
    ['19', 'nineteen'],
    ['20', 'twenty'],
    ['21', 'twenty-one'],
    ['100', 'one hundred'],
    ['101', 'one hundred one'],
    ['1000', 'one thousand'],
    ['1250', 'one thousand two hundred fifty'],
    ['1250000', 'one million two hundred fifty thousand'],
    ['1000001', 'one million one'],
    ['2000000000', 'two billion'],
    ['1000000000000', 'one trillion'],
    ['1000000000000000', 'one quadrillion'],
    [
      '999999999999999999',
      'nine hundred ninety-nine quadrillion nine hundred ninety-nine trillion nine hundred ninety-nine billion nine hundred ninety-nine million nine hundred ninety-nine thousand nine hundred ninety-nine',
    ],
  ])('%s → %s', (n, expected) => {
    expect(words(n, EN)).toBe(expected);
  });
});

describe('decimals, negatives, currency and case', () => {
  it('reads decimals digit by digit', () => {
    expect(words('0,5', ID)).toBe('nol koma lima');
    expect(words('3,14', ID)).toBe('tiga koma satu empat');
    expect(words('0.05', EN)).toBe('zero point zero five');
    expect(words('12.5', EN)).toBe('twelve point five');
    expect(words('1,50', ID)).toBe('satu koma lima nol');
  });

  it('adds minus / negative, but not for zero', () => {
    expect(words('-0,5', ID)).toBe('minus nol koma lima');
    expect(words('-12', ID)).toBe('minus dua belas');
    expect(words('-12', EN)).toBe('negative twelve');
    expect(words('-0', ID)).toBe('nol');
    expect(words('-0,00', ID)).toBe('nol koma nol nol');
  });

  it('puts the currency word last, with English plurals', () => {
    expect(words('1250000', { ...ID, currency: 'rupiah' })).toBe(
      'satu juta dua ratus lima puluh ribu rupiah',
    );
    expect(words('1', { ...EN, currency: 'dollar' })).toBe('one dollar');
    expect(words('2', { ...EN, currency: 'dollar' })).toBe('two dollars');
    expect(words('1.5', { ...EN, currency: 'dollar' })).toBe('one point five dollars');
    expect(words('5', { ...ID, currency: 'dollar' })).toBe('lima dolar');
    expect(words('3', { ...EN, currency: 'euro' })).toBe('three euros');
    expect(words('7', { ...ID, currency: 'custom', customCurrency: ' poin ' })).toBe('tujuh poin');
    expect(words('7', { ...ID, currency: 'custom', customCurrency: '' })).toBe('tujuh');
  });

  it('applies lower, Title and UPPER case', () => {
    expect(applyLetterCase('dua puluh satu', 'title')).toBe('Dua Puluh Satu');
    expect(applyLetterCase('twenty-one dollars', 'title')).toBe('Twenty-One Dollars');
    expect(applyLetterCase('dua puluh', 'upper')).toBe('DUA PULUH');
    expect(applyLetterCase('dua puluh', 'lower')).toBe('dua puluh');
    expect(words('21', { ...ID, letterCase: 'title', currency: 'rupiah' })).toBe('Dua Puluh Satu Rupiah');
  });
});

describe('input parsing', () => {
  function parsed(raw: string, format: 'auto' | 'id' | 'en' = 'auto') {
    const r = parseNumberInput(raw, format);
    if (!r.ok) throw new Error(`"${raw}" failed: ${r.error}`);
    return r.value;
  }

  it('reads Indonesian style 1.250.000,50', () => {
    const v = parsed('1.250.000,50');
    expect(v).toMatchObject({ integer: '1250000', fraction: '50', reading: 'id', ambiguous: false });
  });

  it('reads English style 1,250,000.50', () => {
    const v = parsed('1,250,000.50');
    expect(v).toMatchObject({ integer: '1250000', fraction: '50', reading: 'en', ambiguous: false });
  });

  it('reads a lone 1.250 as Indonesian thousands and says it is ambiguous', () => {
    const v = parsed('1.250');
    expect(v).toMatchObject({ integer: '1250', fraction: '', reading: 'id', ambiguous: true });
    expect(v.explanation).toMatch(/Indonesian/);
    expect(words('1.250', ID)).toBe('seribu dua ratus lima puluh');
    expect(words('1.250', EN)).toBe('one thousand two hundred fifty');
  });

  it('reads a lone 1,250 as English thousands, ambiguous too', () => {
    expect(parsed('1,250')).toMatchObject({ integer: '1250', reading: 'en', ambiguous: true });
  });

  it('treats other single separators as decimals', () => {
    expect(parsed('1.5')).toMatchObject({ integer: '1', fraction: '5', ambiguous: false });
    expect(parsed('1,5')).toMatchObject({ integer: '1', fraction: '5', reading: 'id' });
    expect(parsed('0.250')).toMatchObject({ integer: '0', fraction: '250' });
    expect(parsed('1234.567')).toMatchObject({ integer: '1234', fraction: '567' });
    expect(parsed('.5')).toMatchObject({ integer: '0', fraction: '5' });
  });

  it('lets the format option settle the ambiguity', () => {
    expect(parsed('1.250', 'en')).toMatchObject({ integer: '1', fraction: '250' });
    expect(parsed('1,250', 'id')).toMatchObject({ integer: '1', fraction: '250' });
    expect(parsed('1.250', 'id')).toMatchObject({ integer: '1250' });
  });

  it('accepts plain digits, spaces, signs and a currency prefix', () => {
    expect(parsed('1250000')).toMatchObject({ integer: '1250000', reading: 'plain' });
    expect(parsed(' 1 250 000 ')).toMatchObject({ integer: '1250000' });
    expect(parsed('Rp 1.000')).toMatchObject({ integer: '1000' });
    expect(parsed('Rp. 2.500,75')).toMatchObject({ integer: '2500', fraction: '75' });
    expect(parsed('$5')).toMatchObject({ integer: '5' });
    expect(parsed('+7')).toMatchObject({ negative: false, integer: '7' });
    expect(parsed('−7')).toMatchObject({ negative: true });
    expect(parsed('007')).toMatchObject({ integer: '7' });
  });

  it('is quiet on empty input and plain about the rest', () => {
    expect(parseNumberInput('')).toEqual({ ok: false, error: null });
    expect(parseNumberInput('   ')).toEqual({ ok: false, error: null });
    expect(parseNumberInput('-')).toEqual({ ok: false, error: null });
    for (const bad of ['abc', '12a', '1e5', '1..2', '1.2.3', '1,2,3', '1.25.000', '1.000,00,1', '--5', '5-', '1,000.000,5', '.', ',', '1.', '12,']) {
      const r = parseNumberInput(bad);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.error, bad).toEqual(expect.any(String));
    }
  });

  it('rejects too many digits and too long input', () => {
    expect(parseNumberInput('1'.repeat(19))).toMatchObject({ ok: false });
    expect(parseNumberInput('1'.repeat(18)).ok).toBe(true);
    expect(parseNumberInput('1.' + '5'.repeat(MAX_DECIMAL_DIGITS + 1))).toMatchObject({ ok: false });
    expect(parseNumberInput('1.' + '5'.repeat(MAX_DECIMAL_DIGITS)).ok).toBe(true);
    expect(parseNumberInput('1'.repeat(200))).toMatchObject({ ok: false });
    const beyond = numberToWords('1000000000000000000', ID);
    expect(beyond.ok).toBe(false);
    if (!beyond.ok) expect(beyond.error).toMatch(/quadrillion/);
  });

  it('refuses malformed grouping under forced formats', () => {
    expect(parseNumberInput('1,250', 'id').ok).toBe(true);
    expect(parseNumberInput('12.34.567', 'id').ok).toBe(false);
    expect(parseNumberInput('1,2,3', 'en').ok).toBe(false);
    expect(parseNumberInput('1.5.5', 'en').ok).toBe(false);
  });
});

describe('integerToWords guards', () => {
  it('returns an empty string for non-digits or too long input', () => {
    expect(integerToWords('', 'id')).toBe('nol');
    expect(integerToWords('12x', 'id')).toBe('');
    expect(integerToWords('1'.repeat(19), 'en')).toBe('');
  });
});
