import { describe, expect, it } from 'vitest';
import { DEFAULT_FIND_REPLACE_OPTIONS, runFindAndReplace } from './logic';

describe('find-and-replace logic', () => {
  it('returns empty output for empty text and unchanged text for empty search query', () => {
    expect(
      runFindAndReplace({
        text: '',
        find: 'abc',
        replaceWith: 'xyz',
        options: DEFAULT_FIND_REPLACE_OPTIONS,
      }),
    ).toEqual({ output: '', matchCount: 0, error: null });

    expect(
      runFindAndReplace({
        text: 'hello',
        find: '',
        replaceWith: 'xyz',
        options: DEFAULT_FIND_REPLACE_OPTIONS,
      }),
    ).toEqual({ output: 'hello', matchCount: 0, error: null });
  });

  it('replaces literal strings safely including $ signs and regex metacharacters', () => {
    const res = runFindAndReplace({
      text: 'Price is $10.00 and $10.00',
      find: '$10.00',
      replaceWith: '$15.00 ($1)',
      options: DEFAULT_FIND_REPLACE_OPTIONS,
    });
    expect(res.error).toBeNull();
    expect(res.matchCount).toBe(2);
    expect(res.output).toBe('Price is $15.00 ($1) and $15.00 ($1)');
  });

  it('supports regex capture groups ($1, $&), case-insensitivity, single-match, and invalid syntax errors', () => {
    const captured = runFindAndReplace({
      text: 'foo=10\nBAR=20',
      find: '^([a-z]+)=(\\d+)$',
      replaceWith: '$1 -> $2 ($&)',
      options: {
        useRegex: true,
        caseSensitive: false,
        multiline: true,
        replaceAll: true,
      },
    });
    expect(captured.matchCount).toBe(2);
    expect(captured.output).toBe('foo -> 10 (foo=10)\nBAR -> 20 (BAR=20)');

    const firstOnly = runFindAndReplace({
      text: 'one one one',
      find: 'one',
      replaceWith: 'two',
      options: { ...DEFAULT_FIND_REPLACE_OPTIONS, replaceAll: false },
    });
    expect(firstOnly.matchCount).toBe(1);
    expect(firstOnly.output).toBe('two one one');

    const badRegex = runFindAndReplace({
      text: 'hello',
      find: '([unclosed',
      replaceWith: 'x',
      options: { ...DEFAULT_FIND_REPLACE_OPTIONS, useRegex: true },
    });
    expect(badRegex.error).toMatch(/Invalid regular expression/i);
  });
});
