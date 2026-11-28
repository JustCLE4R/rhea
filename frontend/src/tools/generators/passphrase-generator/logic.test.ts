import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PASSPHRASE_OPTIONS,
  MAX_COUNT,
  MAX_WORDS,
  MIN_WORDS,
  calculatePassphraseEntropy,
  generatePassphrase,
  generatePassphrases,
  getPassphraseStrength,
  randomInt,
  type PassphraseOptions,
  type RandomSource,
} from './logic';
import { WORDLIST } from './wordlist';

function sequenceSource(values: number[]): RandomSource {
  let index = 0;
  return (buffer) => {
    for (let i = 0; i < buffer.length; i += 1) {
      buffer[i] = values[index % values.length] ?? 0;
      index += 1;
    }
  };
}

const opts = (overrides: Partial<PassphraseOptions> = {}): PassphraseOptions => ({
  ...DEFAULT_PASSPHRASE_OPTIONS,
  ...overrides,
});

describe('wordlist integrity', () => {
  it('contains at least 1,000 unique lowercase alphabetic words', () => {
    expect(WORDLIST.length).toBeGreaterThanOrEqual(1000);
    expect(new Set(WORDLIST).size).toBe(WORDLIST.length);
    for (const word of WORDLIST) {
      expect(word).toMatch(/^[a-z]{3,12}$/);
    }
  });
});

describe('randomInt rejection sampling', () => {
  it('redraws values in the biased modulo tail', () => {
    const source = sequenceSource([0xffffffff, 0xfffffffe, 5]);
    expect(randomInt(3, source)).toBe(5 % 3);
  });

  it('throws RangeError for invalid bounds', () => {
    expect(() => randomInt(0)).toThrow(RangeError);
    expect(() => randomInt(-2)).toThrow(RangeError);
  });
});

describe('generatePassphrase & generatePassphrases', () => {
  it('is deterministic with an injected RandomSource', () => {
    const src = () => sequenceSource([0, 1, 2, 3, 4]);
    const a = generatePassphrase(opts({ wordCount: 4 }), src());
    const b = generatePassphrase(opts({ wordCount: 4 }), src());
    expect(a).toBe(b);
    expect(a.split('-')).toHaveLength(4);
  });

  it('supports all separators, capitalization modes, and numeric suffixes', () => {
    const titleUnder = generatePassphrase(
      opts({ wordCount: 3, separator: 'underscore', capitalization: 'capitalize', includeNumber: true }),
      sequenceSource([10, 20, 30, 42]),
    );
    expect(titleUnder).toMatch(/^[A-Z][a-z]+_[A-Z][a-z]+_[A-Z][a-z]+_42$/);

    const upperDot = generatePassphrase(
      opts({ wordCount: 3, separator: 'dot', capitalization: 'uppercase' }),
      sequenceSource([1, 2, 3]),
    );
    expect(upperDot).toMatch(/^[A-Z]+\.[A-Z]+\.[A-Z]+$/);

    const noSep = generatePassphrase(opts({ wordCount: 3, separator: 'none' }));
    expect(noSep).toMatch(/^[a-z]+$/);
  });

  it.each([MIN_WORDS, 6, MAX_WORDS])('generates %i words per passphrase', (wordCount) => {
    const phrase = generatePassphrase(opts({ wordCount, separator: 'space' }));
    expect(phrase.split(' ')).toHaveLength(wordCount);
  });

  it('generates distinct bulk passphrases and validates bounds', () => {
    const batch = generatePassphrases(opts({ wordCount: 5 }), MAX_COUNT);
    expect(batch.error).toBeNull();
    expect(batch.passphrases).toHaveLength(MAX_COUNT);
    expect(new Set(batch.passphrases).size).toBe(MAX_COUNT);

    expect(generatePassphrases(opts({ wordCount: 2 }), 5).error).toMatch(/Word count/);
    expect(generatePassphrases(opts({ wordCount: 11 }), 5).error).toMatch(/Word count/);
    expect(generatePassphrases(opts(), 0).error).toMatch(/Count/);
    expect(generatePassphrases(opts(), 21).error).toMatch(/Count/);
  });

  it('computes accurate entropy and strength labels', () => {
    const baseEntropy = calculatePassphraseEntropy(opts({ wordCount: 5 }), 1024);
    expect(baseEntropy).toBeCloseTo(50, 5);
    const withExtras = calculatePassphraseEntropy(
      opts({ wordCount: 5, capitalization: 'random', includeNumber: true }),
      1024,
    );
    expect(withExtras).toBeCloseTo(50 + 5 + Math.log2(100), 5);
    expect(getPassphraseStrength(30).label).toBe('Very weak');
    expect(getPassphraseStrength(52).label).toBe('Fair');
    expect(getPassphraseStrength(65).label).toBe('Strong');
    expect(getPassphraseStrength(82).label).toBe('Very strong');
  });
});
