import { describe, expect, it } from 'vitest';
import { convertBase64, decodeBase64, decodeToBytes, encodeBase64, encodeBytes } from './logic';

const urlSafe = { urlSafe: true, omitPadding: false };
const urlSafeNoPad = { urlSafe: true, omitPadding: true };

describe('encodeBase64', () => {
  it('encodes ASCII text', () => {
    expect(encodeBase64('Hello, World!')).toBe('SGVsbG8sIFdvcmxkIQ==');
    expect(encodeBase64('f')).toBe('Zg==');
    expect(encodeBase64('fo')).toBe('Zm8=');
    expect(encodeBase64('foo')).toBe('Zm9v');
  });

  it('encodes Unicode and emoji as UTF-8 (where btoa would throw)', () => {
    expect(() => btoa('🚀')).toThrow();
    expect(encodeBase64('🚀')).toBe('8J+agA==');
    expect(encodeBase64('日本語')).toBe('5pel5pys6Kqe');
    expect(encodeBase64('héllo')).toBe('aMOpbGxv');
  });

  it('uses the URL-safe alphabet and optional padding removal', () => {
    // 0xfb 0xff 0xbf -> "+/+/" in standard Base64
    const bytes = new Uint8Array([0xfb, 0xff, 0xbf]);
    expect(encodeBytes(bytes)).toBe('+/+/');
    expect(encodeBytes(bytes, urlSafe)).toBe('-_-_');
    expect(encodeBase64('?>', urlSafe)).toBe('Pz4=');
    expect(encodeBase64('?>', urlSafeNoPad)).toBe('Pz4');
  });

  it('can omit padding in standard mode too', () => {
    expect(encodeBase64('f', { urlSafe: false, omitPadding: true })).toBe('Zg');
  });

  it('handles large inputs without exceeding argument limits', () => {
    const text = 'a'.repeat(200_000);
    expect(decodeBase64(encodeBase64(text)).output).toBe(text);
  });
});

describe('decodeBase64', () => {
  it('decodes ASCII and Unicode', () => {
    expect(decodeBase64('SGVsbG8sIFdvcmxkIQ==')).toEqual({ output: 'Hello, World!', error: null });
    expect(decodeBase64('8J+agA==').output).toBe('🚀');
    expect(decodeBase64('5pel5pys6Kqe').output).toBe('日本語');
  });

  it('accepts URL-safe and unpadded input', () => {
    expect(decodeBase64('Pz4').output).toBe('?>');
    expect(decodeBase64('8J-agA').output).toBe('🚀');
  });

  it('ignores whitespace and line breaks', () => {
    expect(decodeBase64('SGVs\nbG8s IFdv\r\ncmxkIQ==').output).toBe('Hello, World!');
  });

  it('round-trips arbitrary Unicode text in every mode', () => {
    const samples = ['', 'a', 'Привет мир', '👨‍👩‍👧‍👦 family', 'tab\tnewline\n', '∑ ≠ ∞ 🎉'];
    for (const text of samples) {
      for (const options of [undefined, urlSafe, urlSafeNoPad]) {
        expect(decodeBase64(encodeBase64(text, options)).output).toBe(text);
      }
    }
  });

  it.each([
    ['SGVsbG8@', /Invalid character '@'/],
    ['SGVs=bG8=', /Padding/],
    ['Zg===', /Too much padding/],
    ['abcde', /Invalid length/],
    ['Zg=', /Incorrect padding/],
  ])('rejects malformed input %s', (input, message) => {
    const result = decodeBase64(input);
    expect(result.output).toBe('');
    expect(result.error).toMatch(message);
  });

  it('reports non-UTF-8 binary payloads', () => {
    // 0xff 0xfe is never valid UTF-8
    expect(decodeBase64('//4=').error).toMatch(/not valid UTF-8/);
  });

  it('decodes empty input to empty output', () => {
    expect(decodeBase64('')).toEqual({ output: '', error: null });
    expect(decodeToBytes('   ').bytes).toEqual(new Uint8Array(0));
  });
});

describe('convertBase64', () => {
  it('dispatches on mode', () => {
    expect(convertBase64('hi', 'encode').output).toBe('aGk=');
    expect(convertBase64('aGk=', 'decode').output).toBe('hi');
  });

  it('returns empty output for empty input in both modes', () => {
    expect(convertBase64('', 'encode')).toEqual({ output: '', error: null });
    expect(convertBase64('', 'decode')).toEqual({ output: '', error: null });
  });
});
