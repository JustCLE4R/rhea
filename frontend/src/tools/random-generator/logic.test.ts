import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INT_OPTIONS,
  DEFAULT_STRING_OPTIONS,
  flipCoins,
  generateRandomIntegers,
  generateRandomStrings,
  randomIntBelow,
  rollDice,
  type RandomSource,
} from './logic';

function sequenceSource(values: number[]): RandomSource {
  let idx = 0;
  return (buf) => {
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] = values[idx % values.length] ?? 0;
      idx += 1;
    }
  };
}

describe('random-generator logic', () => {
  it('performs unbiased rejection sampling in randomIntBelow including large >32-bit spans', () => {
    expect(randomIntBelow(3, sequenceSource([0xffffffff, 4]))).toBe(1);
    const val53 = randomIntBelow(6_000_000_000, sequenceSource([0, 123_456]));
    expect(val53).toBe(123_456);
  });

  it('generates integers in range with and without duplicates and supports sorting', () => {
    const uniqueAll = generateRandomIntegers({
      min: 1,
      max: 10,
      count: 10,
      allowDuplicates: false,
      sortOrder: 'asc',
    });
    expect(uniqueAll.error).toBeNull();
    expect(uniqueAll.numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const hugeUnique = generateRandomIntegers({
      min: -500_000_000,
      max: 500_000_000,
      count: 25,
      allowDuplicates: false,
      sortOrder: 'desc',
    });
    expect(hugeUnique.error).toBeNull();
    expect(new Set(hugeUnique.numbers).size).toBe(25);
    expect(hugeUnique.numbers).toEqual([...hugeUnique.numbers].sort((a, b) => b - a));
  });

  it('validates invalid integer range inputs', () => {
    expect(generateRandomIntegers({ ...DEFAULT_INT_OPTIONS, min: 50, max: 10 }).error).toMatch(
      /less than or equal/,
    );
    expect(
      generateRandomIntegers({ ...DEFAULT_INT_OPTIONS, min: 1, max: 5, count: 6, allowDuplicates: false })
        .error,
    ).toMatch(/Cannot draw 6 unique/);
  });

  it('generates hex, base64url, and custom-charset tokens', () => {
    const hex = generateRandomStrings({ ...DEFAULT_STRING_OPTIONS, preset: 'hex', length: 32, count: 3 });
    expect(hex.error).toBeNull();
    for (const s of hex.strings) expect(s).toMatch(/^[0-9a-f]{32}$/);

    const custom = generateRandomStrings({
      preset: 'custom',
      length: 12,
      count: 2,
      customCharset: '✨🚀',
    });
    expect(custom.error).toBeNull();
    expect([...(custom.strings[0] ?? '')]).toHaveLength(12);

    expect(
      generateRandomStrings({ ...DEFAULT_STRING_OPTIONS, preset: 'custom', customCharset: 'A' }).error,
    ).toMatch(/at least 2 distinct/);
  });

  it('flips coins and rolls polyhedral dice deterministically', () => {
    const coins = flipCoins(4, sequenceSource([0, 1, 0, 0]));
    expect(coins).toEqual({ flips: ['Heads', 'Tails', 'Heads', 'Heads'], heads: 3, tails: 1 });

    const dice = rollDice(3, 20, sequenceSource([0, 19, 9]));
    expect(dice).toEqual({ rolls: [1, 20, 10], total: 31, min: 1, max: 20 });
  });
});
