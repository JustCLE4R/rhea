import { describe, expect, it } from 'vitest';
import { convertAllCases, convertCase, tokenizeWords } from './logic';

describe('case-converter logic', () => {
  it('returns empty strings for empty input across all variants', () => {
    const all = convertAllCases('');
    expect(all).toHaveLength(9);
    expect(all.every((c) => c.value === '')).toBe(true);
  });

  it('splits acronyms, camelCase, snake_case, and Unicode words accurately', () => {
    expect(tokenizeWords('parseHTMLResponseFromAPI')).toEqual([
      'parse',
      'HTML',
      'Response',
      'From',
      'API',
    ]);
    expect(tokenizeWords('café_menu-items')).toEqual(['café', 'menu', 'items']);
  });

  it('converts across all 9 target cases including multi-line inputs', () => {
    const src = 'parseHTMLResponse';
    expect(convertCase(src, 'camel')).toBe('parseHtmlResponse');
    expect(convertCase(src, 'pascal')).toBe('ParseHtmlResponse');
    expect(convertCase(src, 'snake')).toBe('parse_html_response');
    expect(convertCase(src, 'kebab')).toBe('parse-html-response');
    expect(convertCase(src, 'constant')).toBe('PARSE_HTML_RESPONSE');
    expect(convertCase('the lord of the API', 'title')).toBe('The Lord of the API');
    expect(convertCase('HELLO WORLD. SECOND SENTENCE!', 'sentence')).toBe(
      'Hello world. Second sentence!',
    );
    expect(convertCase('café', 'upper')).toBe('CAFÉ');
    expect(convertCase('CAFÉ', 'lower')).toBe('café');
  });
});
