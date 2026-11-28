import { describe, expect, it } from 'vitest';
import {
  AMBIGUOUS_CHARACTERS,
  CHARSETS,
  DEFAULT_PASSWORD_OPTIONS,
  MAX_LENGTH,
  MIN_LENGTH,
  calculateEntropy,
  generatePassword,
  generatePasswords,
  getActiveCharsets,
  getPoolSize,
  getStrength,
  randomInt,
  type PasswordOptions,
  type RandomSource,
} from './logic';

const opts = (overrides: Partial<PasswordOptions> = {}): PasswordOptions => ({
  ...DEFAULT_PASSWORD_OPTIONS,
  ...overrides,
});

/** Deterministic source that replays the given values in a loop. */
function sequenceSource(values: number[]): RandomSource {
  let index = 0;
  return (buffer) => {
    for (let i = 0; i < buffer.length; i += 1) {
      buffer[i] = values[index % values.length] ?? 0;
      index += 1;
    }
  };
}

const containsAny = (text: string, chars: string) => [...text].some((char) => chars.includes(char));

describe('randomInt', () => {
  it('rejects values in the biased tail (rejection sampling)', () => {
    // For max = 3, limit = 2^32 - (2^32 % 3) = 4294967295. Values >= limit must be redrawn.
    const source = sequenceSource([0xffffffff, 0xffffffff, 7]);
    expect(randomInt(3, source)).toBe(7 % 3);
  });

  it('returns values within range and roughly uniform', () => {
    const counts = [0, 0, 0, 0, 0, 0];
    const draws = 60_000;
    for (let i = 0; i < draws; i += 1) {
      const value = randomInt(6);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(6);
      counts[value] = (counts[value] ?? 0) + 1;
    }
    for (const count of counts) {
      // Expected 10,000 each; allow generous ±10% to keep the test stable.
      expect(count).toBeGreaterThan(9_000);
      expect(count).toBeLessThan(11_000);
    }
  });

  it('throws on invalid ranges', () => {
    expect(() => randomInt(0)).toThrow(RangeError);
    expect(() => randomInt(1.5)).toThrow(RangeError);
  });
});

describe('generatePassword', () => {
  it.each([MIN_LENGTH, 16, 64, MAX_LENGTH])('produces exactly %i characters', (length) => {
    expect(generatePassword(opts({ length }))).toHaveLength(length);
  });

  it('always includes every enabled character set', () => {
    for (let i = 0; i < 200; i += 1) {
      const password = generatePassword(opts({ length: MIN_LENGTH }));
      expect(containsAny(password, CHARSETS.uppercase)).toBe(true);
      expect(containsAny(password, CHARSETS.lowercase)).toBe(true);
      expect(containsAny(password, CHARSETS.numbers)).toBe(true);
      expect(containsAny(password, CHARSETS.symbols)).toBe(true);
    }
  });

  it('only uses characters from enabled sets', () => {
    const password = generatePassword(
      opts({ length: 128, uppercase: false, symbols: false, numbers: true, lowercase: true }),
    );
    expect(password).toMatch(/^[a-z0-9]+$/);
  });

  it('excludes ambiguous characters when requested', () => {
    for (let i = 0; i < 50; i += 1) {
      const password = generatePassword(opts({ length: 128, excludeAmbiguous: true }));
      expect(containsAny(password, AMBIGUOUS_CHARACTERS)).toBe(false);
    }
  });

  it('works with a single character set', () => {
    expect(generatePassword(opts({ uppercase: false, lowercase: false, symbols: false }))).toMatch(/^\d{20}$/);
  });

  it('is deterministic for a deterministic source', () => {
    const source = () => sequenceSource([1, 5, 9, 13, 42, 7]);
    expect(generatePassword(opts(), source())).toBe(generatePassword(opts(), source()));
  });

  it('throws when no character set is enabled', () => {
    expect(() =>
      generatePassword(opts({ uppercase: false, lowercase: false, numbers: false, symbols: false })),
    ).toThrow(/at least one/);
  });
});

describe('generatePasswords', () => {
  it('generates the requested number of distinct passwords', () => {
    const { passwords, error } = generatePasswords(opts(), 20);
    expect(error).toBeNull();
    expect(passwords).toHaveLength(20);
    expect(new Set(passwords).size).toBe(20);
  });

  it.each([0, 21, 2.5])('rejects count %s', (count) => {
    expect(generatePasswords(opts(), count)).toEqual({ passwords: [], error: expect.stringMatching(/Count/) });
  });

  it.each([7, 129, 10.5])('rejects length %s', (length) => {
    expect(generatePasswords(opts({ length }), 1).error).toMatch(/Length/);
  });

  it('reports an error when every set is disabled', () => {
    const result = generatePasswords(
      opts({ uppercase: false, lowercase: false, numbers: false, symbols: false }),
      3,
    );
    expect(result).toEqual({ passwords: [], error: 'Select at least one character set.' });
  });
});

describe('entropy & strength', () => {
  it('computes pool sizes', () => {
    expect(getPoolSize(opts())).toBe(26 + 26 + 10 + CHARSETS.symbols.length);
    expect(getPoolSize(opts({ symbols: false, excludeAmbiguous: true }))).toBe(26 + 26 + 10 - 5);
    expect(getActiveCharsets(opts({ uppercase: false, lowercase: false, symbols: false }))).toEqual([
      '0123456789',
    ]);
  });

  it('calculates entropy as length × log2(pool)', () => {
    expect(calculateEntropy(16, 26)).toBeCloseTo(75.21, 2);
    expect(calculateEntropy(8, 10)).toBeCloseTo(26.58, 2);
    expect(calculateEntropy(0, 26)).toBe(0);
    expect(calculateEntropy(10, 1)).toBe(0);
  });

  it('maps entropy to strength labels', () => {
    expect(getStrength(20).label).toBe('Very weak');
    expect(getStrength(40).label).toBe('Weak');
    expect(getStrength(50).label).toBe('Fair');
    expect(getStrength(70).label).toBe('Strong');
    expect(getStrength(128)).toEqual({ label: 'Very strong', score: 4 });
  });
});
