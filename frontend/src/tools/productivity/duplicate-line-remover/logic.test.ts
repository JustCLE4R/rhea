import { describe, expect, it } from 'vitest';
import { DEFAULT_DEDUPE_OPTIONS, deduplicateLines } from './logic';

describe('duplicate-line-remover logic', () => {
  it('returns empty output and zeroes for empty input', () => {
    expect(deduplicateLines('')).toEqual({
      output: '',
      totalInputLines: 0,
      uniqueLines: 0,
      duplicatesRemoved: 0,
      frequencies: [],
      error: null,
    });
  });

  it('deduplicates respecting case-sensitivity, trim, blank lines, and keep-first vs keep-last', () => {
    const src = 'Apple\n  apple  \nBanana\n\nApple';

    const insensitiveFirst = deduplicateLines(src, {
      caseSensitive: false,
      trimBeforeCompare: true,
      ignoreBlankLines: true,
      keepOrder: 'first',
    });
    expect(insensitiveFirst.output).toBe('Apple\nBanana');
    expect(insensitiveFirst.duplicatesRemoved).toBe(2);
    expect(insensitiveFirst.frequencies[0]).toEqual({ line: 'Apple', count: 3 });

    const keepLast = deduplicateLines('a\nb\na', {
      ...DEFAULT_DEDUPE_OPTIONS,
      keepOrder: 'last',
    });
    expect(keepLast.output).toBe('b\na');
  });

  it('safely handles __proto__ and constructor lines without prototype pollution', () => {
    const res = deduplicateLines('__proto__\nconstructor\n__proto__');
    expect(res.output).toBe('__proto__\nconstructor');
    expect(res.duplicatesRemoved).toBe(1);
  });
});
