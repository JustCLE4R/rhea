import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STRING_ESCAPE_OPTIONS,
  SAMPLE_STRINGS,
  convertStringEscape,
  type EscapeFormat,
  type StringEscapeOptions,
} from './logic';

function run(input: string, overrides: Partial<StringEscapeOptions> = {}) {
  return convertStringEscape(input, { ...DEFAULT_STRING_ESCAPE_OPTIONS, ...overrides });
}

describe('convertStringEscape', () => {
  it('returns empty output and no error for empty input across all modes', () => {
    const formats: EscapeFormat[] = ['json', 'javascript', 'regex', 'sql'];
    for (const format of formats) {
      expect(run('', { format, direction: 'escape' })).toEqual({ output: '', error: null });
      expect(run('', { format, direction: 'unescape' })).toEqual({ output: '', error: null });
    }
  });

  it('preserves whitespace-only strings when escaping', () => {
    expect(run('   ', { format: 'json', wrapInQuotes: true })).toEqual({
      output: '"   "',
      error: null,
    });
  });

  describe('JSON strings', () => {
    it('escapes and unescapes JSON strings with and without surrounding quotes', () => {
      const raw = 'Line 1\n"Quoted"\tC:\\dir\\file ✨';
      const unquoted = run(raw, { format: 'json', wrapInQuotes: false });
      expect(unquoted).toEqual({
        output: 'Line 1\\n\\"Quoted\\"\\tC:\\\\dir\\\\file ✨',
        error: null,
      });
      expect(run(unquoted.output, { format: 'json', direction: 'unescape' })).toEqual({
        output: raw,
        error: null,
      });

      const quoted = run(raw, { format: 'json', wrapInQuotes: true });
      expect(quoted.output).toBe(`"${unquoted.output}"`);
      expect(run(quoted.output, { format: 'json', direction: 'unescape' })).toEqual({
        output: raw,
        error: null,
      });
    });

    it('decodes \\uXXXX escapes and rejects invalid JSON escapes', () => {
      expect(run('\\u0041\\u2728', { format: 'json', direction: 'unescape' })).toEqual({
        output: 'A✨',
        error: null,
      });
      expect(run('bad \\q escape', { format: 'json', direction: 'unescape' }).error).toMatch(
        /Invalid JSON escape sequence '\\q'/,
      );
      expect(run('bad \\u12G4', { format: 'json', direction: 'unescape' }).error).toMatch(
        /Invalid Unicode escape/,
      );
      expect(run('unescaped " inside', { format: 'json', direction: 'unescape' }).error).toMatch(
        /Unescaped double quote/,
      );
    });
  });

  describe('JavaScript string literals', () => {
    it('escapes single, double, and backtick template literals including ${...}', () => {
      const raw = "It's \"ok\" `${x}`\n";
      expect(
        run(raw, { format: 'javascript', jsQuote: 'single', wrapInQuotes: true }).output,
      ).toBe("'It\\'s \"ok\" `${x}`\\n'");
      expect(
        run(raw, { format: 'javascript', jsQuote: 'double', wrapInQuotes: true }).output,
      ).toBe('"It\'s \\"ok\\" `${x}`\\n"');
      expect(
        run(raw, { format: 'javascript', jsQuote: 'backtick', wrapInQuotes: true }).output,
      ).toBe('`It\'s "ok" \\`\\${x}\\`\\n`');
    });

    it('handles NUL bytes followed by digits safely and decodes \\xHH and \\u{...}', () => {
      const nulWithDigit = run('\x009', { format: 'javascript' });
      expect(nulWithDigit.output).toBe('\\x009');
      expect(run('\\x48\\x69 \\u{1F680}', { format: 'javascript', direction: 'unescape' })).toEqual({
        output: 'Hi 🚀',
        error: null,
      });
      expect(
        run('\\u{110000}', { format: 'javascript', direction: 'unescape' }).error,
      ).toMatch(/exceeds maximum 0x10FFFF/);
    });
  });

  describe('Regex patterns', () => {
    it('escapes and unescapes all regex metacharacters cleanly', () => {
      const raw = 'price: $19.99 (USD/EUR) [a-z]+?';
      const escaped = run(raw, { format: 'regex', wrapInQuotes: true });
      expect(escaped.output).toBe('/price: \\$19\\.99 \\(USD\\/EUR\\) \\[a\\-z\\]\\+\\?/');
      const regex = new RegExp(escaped.output.slice(1, -1));
      expect(regex.test(raw)).toBe(true);
      expect(run(escaped.output, { format: 'regex', direction: 'unescape' })).toEqual({
        output: raw,
        error: null,
      });
    });

    it('rejects regex character classes like \\d when unescaping to literal text', () => {
      expect(run('item-\\d+', { format: 'regex', direction: 'unescape' }).error).toMatch(
        /Cannot unescape regex token '\\d'/,
      );
    });
  });

  describe('SQL string literals', () => {
    it('doubles single quotes and unescapes SQL literals', () => {
      const raw = "O'Reilly's book";
      const escaped = run(raw, { format: 'sql', wrapInQuotes: true });
      expect(escaped).toEqual({ output: "'O''Reilly''s book'", error: null });
      expect(run(escaped.output, { format: 'sql', direction: 'unescape' })).toEqual({
        output: raw,
        error: null,
      });
    });

    it('flags unescaped single quotes inside quoted SQL literals and NUL bytes', () => {
      expect(run("'O'Reilly'", { format: 'sql', direction: 'unescape' }).error).toMatch(
        /Unescaped single quote/,
      );
      expect(run('bad\0byte', { format: 'sql', direction: 'escape' }).error).toMatch(/NUL/);
    });
  });

  it('round-trips every sample string', () => {
    for (const [format, sample] of Object.entries(SAMPLE_STRINGS) as [EscapeFormat, string][]) {
      const escaped = run(sample, { format, direction: 'escape', wrapInQuotes: true });
      expect(escaped.error).toBeNull();
      const unescaped = run(escaped.output, { format, direction: 'unescape' });
      expect(unescaped).toEqual({ output: sample, error: null });
    }
  });
});
