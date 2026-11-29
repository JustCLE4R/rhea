import { describe, expect, it } from 'vitest';
import { DEFAULT_CLEANER_OPTIONS, cleanText, stripHtmlTagsPure } from './logic';

describe('text-cleaner logic', () => {
  it('returns empty output and zero removals for empty input', () => {
    expect(cleanText('')).toEqual({
      output: '',
      charsRemoved: 0,
      linesRemoved: 0,
      error: null,
    });
  });

  it('trims lines, collapses spaces, and drops blank lines', () => {
    const res = cleanText('   hello    world  \n\n   second   line   \n   ', DEFAULT_CLEANER_OPTIONS);
    expect(res.output).toBe('hello world\nsecond line');
    expect(res.linesRemoved).toBe(2);
    expect(res.charsRemoved).toBeGreaterThan(10);
  });

  it('strips HTML tags purely while keeping math comparisons like 2 < 5 intact', () => {
    expect(
      stripHtmlTagsPure('<div class="a>b">Hello <b>world</b><!-- secret --> & 2 < 5</div>'),
    ).toBe('Hello world & 2 < 5');

    const xss = cleanText('<img src=x onerror="alert(1)">Safe', {
      ...DEFAULT_CLEANER_OPTIONS,
      stripHtmlTags: true,
    });
    expect(xss.output).toBe('Safe');
  });

  it('removes accents/diacritics and strips non-ASCII characters when enabled', () => {
    const res = cleanText('Café Résumé Straße 🚀', {
      ...DEFAULT_CLEANER_OPTIONS,
      removeAccents: true,
      stripNonAscii: true,
    });
    expect(res.output).toBe('Cafe Resume Strasse');
  });
});
