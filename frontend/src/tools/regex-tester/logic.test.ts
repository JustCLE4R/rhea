import { describe, expect, it } from 'vitest';
import { SAMPLE, buildRegex, normalizeFlags, runRegex, toSegments, type RegexRequest } from './logic';

const req = (overrides: Partial<RegexRequest>): RegexRequest => ({
  pattern: '',
  flags: 'g',
  text: '',
  replacement: null,
  ...overrides,
});

describe('runRegex', () => {
  it('finds all matches with positions in global mode', () => {
    const { matches } = runRegex(req({ pattern: '\\d+', text: 'a1 b22 c333' }));
    expect(matches.map((m) => [m.text, m.index, m.end])).toEqual([
      ['1', 1, 2],
      ['22', 4, 6],
      ['333', 8, 11],
    ]);
  });

  it('returns only the first match without the g flag', () => {
    expect(runRegex(req({ pattern: '\\d', flags: '', text: '123' })).matches).toHaveLength(1);
  });

  it('captures numbered and named groups, including non-participating groups', () => {
    const { matches } = runRegex(req({ pattern: SAMPLE.pattern, text: SAMPLE.text }));
    expect(matches).toHaveLength(2);
    expect(matches[0]?.named).toEqual({ user: 'ada', domain: 'example.com' });
    expect(matches[1]?.groups).toEqual(['linus.t', 'kernel.org']);
    const optional = runRegex(req({ pattern: '(a)|(b)', text: 'b' })).matches[0];
    expect(optional?.groups).toEqual([undefined, 'b']);
  });

  it('honours flags i, m, s, u', () => {
    expect(runRegex(req({ pattern: 'abc', flags: 'gi', text: 'ABC abc' })).matches).toHaveLength(2);
    expect(runRegex(req({ pattern: '^x', flags: 'gm', text: 'x\nx' })).matches).toHaveLength(2);
    expect(runRegex(req({ pattern: 'a.b', flags: 's', text: 'a\nb' })).matches).toHaveLength(1);
    expect(runRegex(req({ pattern: '^.$', flags: 'u', text: '🚀' })).matches).toHaveLength(1);
  });

  it('does not loop forever on empty matches (and steps over astral chars in unicode mode)', () => {
    expect(runRegex(req({ pattern: 'x*', text: 'abc' })).matches).toHaveLength(4);
    expect(runRegex(req({ pattern: '', text: 'abc' })).matches).toHaveLength(0);
    expect(runRegex(req({ pattern: '(?:)', flags: 'gu', text: '🚀a' })).matches.map((m) => m.index)).toEqual([0, 2, 3]);
  });

  it('caps the number of matches', () => {
    const result = runRegex(req({ pattern: '.', text: 'x'.repeat(50) }), 10);
    expect(result.matches).toHaveLength(10);
    expect(result.truncated).toBe(true);
  });

  it('previews replacements with $n, $<name> and $&', () => {
    expect(runRegex(req({ pattern: SAMPLE.pattern, text: SAMPLE.text, replacement: SAMPLE.replacement })).replaced).toBe(
      'Contact ada [at] example.com or linus.t [at] kernel.org.\nInvalid: nobody@, @nowhere.com',
    );
    expect(runRegex(req({ pattern: '(\\w+) (\\w+)', flags: '', text: 'hello world', replacement: '$2 $1 [$&]' })).replaced).toBe(
      'world hello [hello world]',
    );
  });

  it('reports syntax errors without throwing', () => {
    const result = runRegex(req({ pattern: '(unclosed' }));
    expect(result.matches).toEqual([]);
    expect(result.error).toMatch(/Invalid regular expression|Unterminated group/);
  });

  it('returns an empty result for an empty pattern', () => {
    expect(runRegex(req({ pattern: '', text: 'abc' }))).toEqual({ matches: [], truncated: false, replaced: null, error: null });
  });
});

describe('helpers', () => {
  it('normalises flags', () => {
    expect(normalizeFlags('ugigx')).toBe('giu');
  });

  it('builds regexes and surfaces errors', () => {
    expect(buildRegex('a+', 'gi').regex?.flags).toBe('gi');
    expect(buildRegex('[', '').error).toBeTruthy();
  });

  it('splits text into highlight segments', () => {
    const text = 'a1b22';
    const { matches } = runRegex(req({ pattern: '\\d+', text }));
    expect(toSegments(text, matches)).toEqual([
      { text: 'a', match: null },
      { text: '1', match: 0 },
      { text: 'b', match: null },
      { text: '22', match: 1 },
    ]);
  });

  it('skips empty matches when segmenting', () => {
    const { matches } = runRegex(req({ pattern: 'x*', text: 'ab' }));
    expect(toSegments('ab', matches)).toEqual([{ text: 'ab', match: null }]);
  });
});
