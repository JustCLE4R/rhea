import { describe, expect, it } from 'vitest';
import { NAMED_ENTITY_COUNT, convertEntities, decodeEntities, encodeEntities } from './logic';

describe('encodeEntities', () => {
  it('escapes the five HTML-significant characters', () => {
    expect(encodeEntities(`<a href="x">Tom & 'Jerry'</a>`).output).toBe(
      '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;',
    );
  });

  it('leaves non-ASCII text alone by default', () => {
    expect(encodeEntities('café © 🚀').output).toBe('café © 🚀');
  });

  it('encodes non-ASCII with named entities where available, numeric otherwise', () => {
    expect(encodeEntities('café © — 🚀', { encodeNonAscii: true, useNamed: true }).output).toBe(
      'caf&eacute; &copy; &mdash; &#x1F680;',
    );
  });

  it('can force numeric entities', () => {
    expect(encodeEntities('é©', { encodeNonAscii: true, useNamed: false }).output).toBe('&#xE9;&#xA9;');
  });

  it('counts created entities', () => {
    expect(encodeEntities('<&>').count).toBe(3);
  });
});

describe('decodeEntities', () => {
  it('decodes named, decimal and hex entities', () => {
    expect(decodeEntities('&lt;p&gt; &copy; &#169; &#xA9; &#XA9; &nbsp;&euro;&hellip;').output).toBe('<p> © © © ©  €…');
  });

  it('decodes astral code points and Greek letters', () => {
    expect(decodeEntities('&#x1F680; &#128640; &Omega;&omega;&sigmaf;').output).toBe('🚀 🚀 Ωως');
  });

  it('leaves unknown and invalid entities unchanged and reports them', () => {
    const result = decodeEntities('&bogus; &#xD800; &#0; &amp;');
    expect(result.output).toBe('&bogus; &#xD800; &#0; &');
    expect(result.unknown).toEqual(['&bogus;', '&#xD800;', '&#0;']);
    expect(result.count).toBe(1);
  });

  it('ignores ampersands that are not entities', () => {
    expect(decodeEntities('a & b && c &amp d').output).toBe('a & b && c &amp d');
  });

  it('round-trips arbitrary text', () => {
    const text = `<div class="x">Ünïcødé & 'quotes' 🚀 ≠ ∞</div>`;
    for (const options of [
      { encodeNonAscii: false, useNamed: true },
      { encodeNonAscii: true, useNamed: true },
      { encodeNonAscii: true, useNamed: false },
    ]) {
      expect(decodeEntities(encodeEntities(text, options).output).output).toBe(text);
    }
  });
});

describe('convertEntities', () => {
  it('returns empty output for empty input', () => {
    expect(convertEntities('', 'decode')).toEqual({ output: '', count: 0, unknown: [] });
  });

  it('ships the full HTML 4 named entity set', () => {
    expect(NAMED_ENTITY_COUNT).toBe(253);
  });
});
