import { describe, expect, it } from 'vitest';
import {
  cleanText,
  decodeBody,
  DESCRIPTION_MAX,
  extractPreviewMeta,
  isHtmlType,
  pickCharset,
  readHead,
  resolveImageUrl,
  SITE_NAME_MAX,
  TITLE_MAX,
} from './preview-html';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('cleanText (value hygiene)', () => {
  it('strips control characters and turns tabs and line breaks into single spaces', () => {
    expect(cleanText('a\u0000b\u0007c', 50)).toBe('abc');
    expect(cleanText('line one\r\nline\ttwo\n\n three', 50)).toBe('line one line two three');
    expect(cleanText('  padded  ', 50)).toBe('padded');
  });

  it('strips bidi overrides and invisible marks that can disguise a URL', () => {
    expect(cleanText('safe\u202Eevil.com/moc.elpmaxe', 80)).toBe('safeevil.com/moc.elpmaxe');
    expect(cleanText('a\u2066b\u2069c\u200Ed\u200Fe\u061Cf\u202Ag\u202Ch', 80)).toBe('abcdefgh');
    expect(cleanText('zero\u200Bwidth\uFEFF', 80)).toBe('zerowidth');
  });

  it('keeps ZWJ emoji sequences and ordinary Unicode', () => {
    expect(cleanText('👨‍👩‍👧 Café Привет 你好', 80)).toBe('👨‍👩‍👧 Café Привет 你好');
  });

  it('caps by characters with an ellipsis, counting emoji as one, and passes short text through', () => {
    expect(cleanText('abcdef', 6)).toBe('abcdef');
    expect(cleanText('abcdefg', 6)).toBe('abcde…');
    expect(cleanText('😀'.repeat(10), 4)).toBe('😀😀😀…');
    expect(cleanText('x'.repeat(TITLE_MAX + 50), TITLE_MAX)).toHaveLength(TITLE_MAX);
    expect(cleanText('x'.repeat(DESCRIPTION_MAX + 50), DESCRIPTION_MAX)).toHaveLength(DESCRIPTION_MAX);
    expect(cleanText('x'.repeat(SITE_NAME_MAX + 50), SITE_NAME_MAX)).toHaveLength(SITE_NAME_MAX);
  });

  it('returns an empty string for non-strings and empty input', () => {
    expect(cleanText(undefined, 10)).toBe('');
    expect(cleanText(null, 10)).toBe('');
    expect(cleanText(42, 10)).toBe('');
    expect(cleanText('', 10)).toBe('');
    expect(cleanText('   ', 10)).toBe('');
    expect(cleanText('abc', 0)).toBe('…');
  });
});

describe('readHead', () => {
  it('reads the title, meta tags and charset, first occurrence wins, names are case-insensitive', () => {
    const head = readHead(
      '<!doctype html><html><head><META NAME="Description" content="first"><meta name="description" content="second"><meta property="og:title" content="OG"><meta charset="utf-8"><title>Hello &amp; welcome</title></head><body><title>ignored</title></body></html>',
    );
    expect(head.title).toBe('Hello & welcome');
    expect(head.meta.get('description')).toBe('first');
    expect(head.meta.get('og:title')).toBe('OG');
    expect(head.charset).toBe('utf-8');
  });

  it('decodes entities in attribute values', () => {
    expect(readHead('<head><meta property="og:description" content="Fish &amp; chips &lt;3 &#233;"></head>').meta.get('og:description')).toBe('Fish & chips <3 é');
  });

  it('stops at <body>: tags in the body are never read', () => {
    const head = readHead('<head><title>T</title></head><body><meta property="og:title" content="late"><title>late</title></body>');
    expect(head.meta.has('og:title')).toBe(false);
    expect(head.title).toBe('T');
  });

  it('stops at </head> even when the document has no body tag', () => {
    expect(readHead('<head><title>T</title></head><meta name="description" content="late">').meta.has('description')).toBe(false);
  });

  it('keeps markup inside a title as inert text, and ignores a title inside an svg', () => {
    expect(readHead('<head><title><script>alert(1)</script></title></head>').title).toBe('<script>alert(1)</script>');
    expect(readHead('<head><svg><title>icon</title></svg><title>Real</title></head>').title).toBe('Real');
  });

  it('reads the charset from http-equiv', () => {
    expect(readHead('<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">').charset).toBe('windows-1252');
  });

  it('survives empty, broken and huge input', () => {
    expect(readHead('')).toEqual({ title: null, meta: new Map(), charset: null });
    expect(readHead('<<<>>><meta <title').title).toBeNull();
    expect(readHead(`<head><title>${'a'.repeat(200_000)}</title></head>`).title?.length).toBe(200_000);
  });
});

describe('charset choice and decoding', () => {
  it('prefers a byte-order mark, then the header, then <meta charset>, then UTF-8', () => {
    expect(pickCharset('text/html; charset=iso-8859-1', new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toBe('utf-8');
    expect(pickCharset(null, new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe('utf-16le');
    expect(pickCharset(null, new Uint8Array([0xfe, 0xff, 0x00, 0x41]))).toBe('utf-16be');
    expect(pickCharset('text/html; charset=ISO-8859-1', bytes('<meta charset="utf-8">'))).toBe('iso-8859-1');
    expect(pickCharset('text/html', bytes('<head><meta charset="windows-1252"></head>'))).toBe('windows-1252');
    expect(pickCharset('text/html', bytes('<head><meta http-equiv="Content-Type" content="text/html; charset=shift_jis"></head>'))).toBe('shift_jis');
    expect(pickCharset('text/html', bytes('<p>no declaration</p>'))).toBe('utf-8');
    expect(pickCharset(null, new Uint8Array())).toBe('utf-8');
  });

  it('ignores a charset label the runtime does not know', () => {
    expect(pickCharset('text/html; charset=klingon-9', bytes('hi'))).toBe('utf-8');
    expect(pickCharset('text/html', bytes('<meta charset="klingon-9">'))).toBe('utf-8');
  });

  it('decodes Latin-1 and UTF-8 bodies correctly', () => {
    const latin1 = new Uint8Array([0x3c, 0x70, 0x3e, 0x43, 0x61, 0x66, 0xe9, 0x3c, 0x2f, 0x70, 0x3e]); // <p>Café</p> in ISO-8859-1
    expect(decodeBody(latin1, 'text/html; charset=iso-8859-1')).toBe('<p>Café</p>');
    expect(decodeBody(bytes('<p>Café 你好</p>'), 'text/html; charset=utf-8')).toBe('<p>Café 你好</p>');
    expect(decodeBody(bytes('<p>Café</p>'), null)).toBe('<p>Café</p>');
  });

  it('recognises the two page types only', () => {
    expect(isHtmlType('text/html; charset=utf-8')).toBe(true);
    expect(isHtmlType('Application/XHTML+xml')).toBe(true);
    expect(isHtmlType('application/pdf')).toBe(false);
    expect(isHtmlType('text/plain')).toBe(false);
    expect(isHtmlType(null)).toBe(false);
  });
});

describe('resolveImageUrl', () => {
  const base = 'https://example.com/articles/one';
  it('resolves relative and protocol-relative values against the final URL', () => {
    expect(resolveImageUrl('/img/a.png', base)).toBe('https://example.com/img/a.png');
    expect(resolveImageUrl('a.png', base)).toBe('https://example.com/articles/a.png');
    expect(resolveImageUrl('//cdn.example.net/a.png', base)).toBe('https://cdn.example.net/a.png');
    expect(resolveImageUrl('http://cdn.example.net/a.png', base)).toBe('http://cdn.example.net/a.png');
  });
  it('keeps only http(s) URLs without credentials', () => {
    expect(resolveImageUrl('javascript:alert(1)', base)).toBeNull();
    expect(resolveImageUrl('data:image/png;base64,AAAA', base)).toBeNull();
    expect(resolveImageUrl('file:///etc/passwd', base)).toBeNull();
    expect(resolveImageUrl('https://user:pw@example.com/a.png', base)).toBeNull();
  });
  it('rejects empty, missing and oversized values', () => {
    expect(resolveImageUrl(undefined, base)).toBeNull();
    expect(resolveImageUrl('', base)).toBeNull();
    expect(resolveImageUrl('   ', base)).toBeNull();
    expect(resolveImageUrl(`/${'a'.repeat(2100)}`, base)).toBeNull();
    expect(resolveImageUrl('/x.png', 'not a url')).toBeNull();
  });
});

describe('extractPreviewMeta', () => {
  const page = (head: string) => `<!doctype html><html><head>${head}</head><body>x</body></html>`;

  it('prefers Open Graph over Twitter over plain tags', () => {
    const meta = extractPreviewMeta(
      page(
        '<title>Plain</title><meta name="description" content="plain desc"><meta name="twitter:title" content="TW"><meta name="twitter:description" content="tw desc"><meta property="og:title" content="OG"><meta property="og:description" content="og desc"><meta property="og:site_name" content="Site"><meta property="og:image" content="/i.png">',
      ),
      'https://example.com/p',
    );
    expect(meta).toEqual({ title: 'OG', description: 'og desc', siteName: 'Site', imageUrl: 'https://example.com/i.png' });
  });

  it('falls back to Twitter tags, then <title> and the description meta', () => {
    expect(extractPreviewMeta(page('<meta name="twitter:title" content="TW"><meta name="twitter:image" content="https://cdn.example.net/t.jpg">'), 'https://example.com/')).toMatchObject({
      title: 'TW',
      imageUrl: 'https://cdn.example.net/t.jpg',
    });
    expect(extractPreviewMeta(page('<title>Just a title</title><meta name="description" content="Just a description">'), 'https://example.com/')).toMatchObject({
      title: 'Just a title',
      description: 'Just a description',
    });
  });

  it('sanitises every field and leaves markup as plain text for the page to escape', () => {
    const meta = extractPreviewMeta(page('<title>&lt;script&gt;alert(1)&lt;/script&gt;\u202E</title><meta property="og:description" content="a\u0000b  c\n d">'), 'https://example.com/');
    expect(meta.title).toBe('<script>alert(1)</script>');
    expect(meta.description).toBe('ab c d');
  });

  it('returns empty fields for a page without metadata', () => {
    expect(extractPreviewMeta('<html><body>hi</body></html>', 'https://example.com/')).toEqual({ title: '', description: '', siteName: '', imageUrl: null });
    expect(extractPreviewMeta('', 'https://example.com/')).toEqual({ title: '', description: '', siteName: '', imageUrl: null });
    expect(extractPreviewMeta(page('<meta property="og:image" content="javascript:alert(1)">'), 'https://example.com/').imageUrl).toBeNull();
  });

  it('ignores blank values so the next source is used', () => {
    expect(extractPreviewMeta(page('<meta property="og:title" content="   "><title>Fallback</title>'), 'https://example.com/').title).toBe('Fallback');
  });
});
