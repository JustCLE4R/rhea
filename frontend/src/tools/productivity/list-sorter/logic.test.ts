import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIST_SORTER_OPTIONS,
  processList,
  randomIntUnbiased,
  shuffleArray,
  type RandomSource,
} from './logic';

function sequenceSource(values: readonly number[]): RandomSource {
  let idx = 0;
  return (buf) => {
    for (let i = 0; i < buf.length; i++) {
      buf[i] = values[idx % values.length] ?? 0;
      idx += 1;
    }
  };
}

describe('list-sorter logic', () => {
  it('returns empty output for empty input', () => {
    expect(processList('')).toEqual({ output: '', lineCount: 0, error: null });
  });

  it('supports A-Z, Z-A, natural numeric, length, and reverse sorting', () => {
    const natural = processList('item10\nitem2\nitem1', {
      ...DEFAULT_LIST_SORTER_OPTIONS,
      mode: 'natural-asc',
    });
    expect(natural.output).toBe('item1\nitem2\nitem10');

    const lexAsc = processList('item10\nitem2\nitem1', {
      ...DEFAULT_LIST_SORTER_OPTIONS,
      mode: 'az',
    });
    expect(lexAsc.output).toBe('item1\nitem10\nitem2');

    const byLen = processList('aaa\na\naa', {
      ...DEFAULT_LIST_SORTER_OPTIONS,
      mode: 'length-asc',
    });
    expect(byLen.output).toBe('a\naa\naaa');

    const rev = processList('first\nsecond\nthird', {
      ...DEFAULT_LIST_SORTER_OPTIONS,
      mode: 'reverse',
    });
    expect(rev.output).toBe('third\nsecond\nfirst');
  });

  it('applies prefix, suffix, and single/double quote wrapping cleanly', () => {
    const res = processList('alpha\nbeta', {
      ...DEFAULT_LIST_SORTER_OPTIONS,
      mode: 'az',
      prefix: '  ',
      suffix: ',',
      quoteWrap: 'double',
    });
    expect(res.output).toBe('  "alpha",\n  "beta",');
  });

  it('performs unbiased rejection-sampled Fisher-Yates shuffles with injectable RandomSource', () => {
    // 0xffffffff must be rejected when maxExclusive = 3 (limit = 4294967295)
    expect(randomIntUnbiased(3, sequenceSource([0xffffffff, 4]))).toBe(1);

    const shuffled = shuffleArray(['a', 'b', 'c', 'd'], sequenceSource([0, 0, 0]));
    expect(shuffled).toEqual(['b', 'c', 'd', 'a']);
  });
});
