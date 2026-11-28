import { describe, expect, it } from 'vitest';
import { SAMPLE_URL, buildUrl, convertUrl, decodeUrl, encodeUrl, parseUrl } from './logic';

describe('encode / decode', () => {
  it('encodes components vs full URIs differently', () => {
    expect(encodeUrl('a b&c=d/é', 'component').output).toBe('a%20b%26c%3Dd%2F%C3%A9');
    expect(encodeUrl('https://x.com/a b?q=é&r=1', 'uri').output).toBe('https://x.com/a%20b?q=%C3%A9&r=1');
  });

  it('round-trips Unicode and emoji', () => {
    const text = 'naïve café 🚀 ?&=#';
    expect(decodeUrl(encodeUrl(text, 'component').output, 'component').output).toBe(text);
  });

  it('decodes + as space only when asked', () => {
    expect(decodeUrl('a+b%20c', 'component').output).toBe('a+b c');
    expect(decodeUrl('a+b%20c', 'component', true).output).toBe('a b c');
  });

  it('keeps reserved characters when decoding a full URI', () => {
    expect(decodeUrl('a%2Fb%20c', 'uri').output).toBe('a%2Fb c');
  });

  it('reports malformed percent-encoding with its position', () => {
    const result = decodeUrl('ok%E0%A4%A', 'component');
    expect(result.output).toBe('');
    expect(result.error).toMatch(/Malformed percent-encoding near "%E0%A4" \(position 3\)/);
    expect(decodeUrl('100%', 'component').error).toMatch(/position 4/);
  });

  it('reports unpaired surrogates on encode', () => {
    expect(encodeUrl('\uD800', 'component').error).toMatch(/surrogate/);
  });

  it('returns empty output for empty input', () => {
    expect(convertUrl('', 'decode', 'component')).toEqual({ output: '', error: null });
  });
});

describe('parseUrl', () => {
  it('splits a URL into base, decoded params and hash', () => {
    expect(parseUrl(SAMPLE_URL).parsed).toEqual({
      base: 'https://example.com/search',
      params: [
        { key: 'q', value: 'hello world' },
        { key: 'lang', value: 'en' },
        { key: 'tags', value: 'a,b' },
      ],
      hash: 'results',
    });
  });

  it('keeps repeated keys in order', () => {
    expect(parseUrl('https://x.dev/?a=1&a=2&b=').parsed?.params).toEqual([
      { key: 'a', value: '1' },
      { key: 'a', value: '2' },
      { key: 'b', value: '' },
    ]);
  });

  it('accepts bare query strings', () => {
    expect(parseUrl('?x=1&y=two%20words').parsed).toEqual({
      base: '',
      params: [
        { key: 'x', value: '1' },
        { key: 'y', value: 'two words' },
      ],
      hash: '',
    });
    expect(parseUrl('a=1&b=2').parsed?.params).toHaveLength(2);
  });

  it('rejects relative paths and plain text with guidance', () => {
    expect(parseUrl('/just/a/path').error).toMatch(/Include the scheme/);
    expect(parseUrl('hello world').error).toMatch(/absolute URL/);
  });

  it('returns nothing for empty input', () => {
    expect(parseUrl('  ')).toEqual({ parsed: null, error: null });
  });
});

describe('buildUrl', () => {
  it('rebuilds edited URLs, encoding values and dropping empty keys', () => {
    expect(
      buildUrl({
        base: 'https://example.com/search',
        params: [
          { key: 'q', value: 'a&b c' },
          { key: '', value: 'ignored' },
          { key: 'n', value: '1' },
        ],
        hash: 'top',
      }),
    ).toBe('https://example.com/search?q=a%26b+c&n=1#top');
  });

  it('omits ? and # when there are no params or hash', () => {
    expect(buildUrl({ base: 'https://x.dev/', params: [], hash: '' })).toBe('https://x.dev/');
  });

  it('round-trips a parsed URL', () => {
    const parsed = parseUrl('https://x.dev/p?a=1&b=two#h').parsed;
    if (!parsed) throw new Error('parse failed');
    expect(buildUrl(parsed)).toBe('https://x.dev/p?a=1&b=two#h');
  });
});
