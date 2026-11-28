import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BASE_FORMAT_OPTIONS,
  MAX_INPUT_LENGTH,
  SAMPLE_PRESETS,
  formatAllBases,
  formatBaseValue,
  getBitInfo,
  parseBaseInput,
} from './logic';

describe('parseBaseInput & formatAllBases', () => {
  it('returns null value and no error for empty or whitespace input', () => {
    expect(parseBaseInput('', 'decimal')).toEqual({ value: null, error: null });
    expect(parseBaseInput('   ', 'hex')).toEqual({ value: null, error: null });
  });

  it('converts standard integers across all four bases accurately', () => {
    const { value, error } = parseBaseInput('255', 'decimal');
    expect(error).toBeNull();
    expect(value).toBe(255n);
    expect(formatAllBases(255n)).toEqual({
      binary: '11111111',
      octal: '377',
      decimal: '255',
      hex: 'FF',
    });
  });

  it('preserves full precision well beyond 53-bit Number.MAX_SAFE_INTEGER and 64-bit UInt64', () => {
    // 2^53 + 1 (would lose the +1 if converted through Number)
    const over53 = parseBaseInput('9007199254740993', 'decimal');
    expect(over53.value).toBe(9007199254740993n);
    if (over53.value === null) throw new Error('Expected parsed bigint');
    expect(formatAllBases(over53.value)).toEqual({
      binary: '100000000000000000000000000000000000000000000000000001',
      octal: '400000000000000001',
      decimal: '9007199254740993',
      hex: '20000000000001',
    });

    // 128-bit integer round-trip
    const bigHex = 'FEDCBA9876543210FEDCBA9876543210';
    const parsed128 = parseBaseInput(bigHex, 'hex');
    expect(parsed128.error).toBeNull();
    if (parsed128.value === null) throw new Error('Expected parsed bigint');
    expect(formatBaseValue(parsed128.value, 'hex')).toBe(bigHex);
    const reparsedFromBinary = parseBaseInput(
      formatBaseValue(parsed128.value, 'binary'),
      'binary',
    );
    expect(reparsedFromBinary.value).toBe(parsed128.value);
  });

  it('supports negative values, zero, prefixes, and digit separators', () => {
    expect(parseBaseInput('-0x2a', 'hex').value).toBe(-42n);
    expect(parseBaseInput('-0b1010_1010', 'binary').value).toBe(-170n);
    expect(parseBaseInput('0o755', 'octal').value).toBe(493n);
    expect(parseBaseInput('1,000,000', 'decimal').value).toBe(1000000n);
    expect(parseBaseInput('-0', 'decimal').value).toBe(0n);

    expect(
      formatAllBases(-42n, { uppercaseHex: false, groupDigits: false, includePrefix: true }),
    ).toEqual({
      binary: '-0b101010',
      octal: '-0o52',
      decimal: '-42',
      hex: '-0x2a',
    });
  });

  it('formats digit groups cleanly when groupDigits is enabled', () => {
    expect(
      formatAllBases(0xdeadbeefn, {
        uppercaseHex: true,
        groupDigits: true,
        includePrefix: true,
      }),
    ).toEqual({
      binary: '0b1101 1110 1010 1101 1011 1110 1110 1111',
      octal: '0o33_653_337_357',
      decimal: '3,735,928,559',
      hex: '0xDEAD_BEEF',
    });
  });

  it('computes accurate bit and byte lengths', () => {
    expect(getBitInfo(0n)).toEqual({
      bitLength: 1,
      byteLength: 1,
      isNegative: false,
      exceedsSafeInteger: false,
    });
    expect(getBitInfo(255n).bitLength).toBe(8);
    expect(getBitInfo(256n).byteLength).toBe(2);
    expect(getBitInfo(9007199254740993n).exceedsSafeInteger).toBe(true);
  });

  it.each([
    ['10201', 'binary', /Invalid character '2' at position 3/],
    ['789', 'octal', /Invalid character '8' at position 2/],
    ['12A4', 'decimal', /Invalid character 'A' at position 3/],
    ['0xFF', 'decimal', /Invalid character 'x' at position 2/],
    ['DEADG', 'hex', /Invalid character 'G' at position 5/],
    ['0x', 'hex', /Enter at least one valid digit/],
    ['-', 'decimal', /Enter at least one valid digit/],
  ] as const)('rejects invalid input %j in %s', (bad, base, pattern) => {
    const result = parseBaseInput(bad, base);
    expect(result.value).toBeNull();
    expect(result.error).toMatch(pattern);
  });

  it('rejects overly long inputs safely', () => {
    const huge = '1'.repeat(MAX_INPUT_LENGTH + 1);
    expect(parseBaseInput(huge, 'binary').error).toMatch(/exceeds maximum length/);
  });

  it('parses all sample presets cleanly', () => {
    for (const preset of SAMPLE_PRESETS) {
      const parsed = parseBaseInput(preset.decimal, 'decimal');
      expect(parsed.error).toBeNull();
      if (parsed.value === null) throw new Error('Expected parsed bigint');
      expect(
        formatBaseValue(parsed.value, 'decimal', DEFAULT_BASE_FORMAT_OPTIONS),
      ).toBe(preset.decimal);
    }
  });
});
