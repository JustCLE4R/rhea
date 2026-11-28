import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FAVICON_OPTIONS,
  buildFaviconHtmlLinks,
  buildSiteWebmanifest,
  encodePngFramesToIco,
} from './logic';

const MOCK_PNG_16 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03,
]);
const MOCK_PNG_32 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x10, 0x20, 0x30, 0x40, 0x50,
]);

describe('favicon-generator logic', () => {
  it('encodes a multi-frame binary .ico file with valid ICONDIR and ICONDIRENTRY offsets', () => {
    const res = encodePngFramesToIco([
      { width: 16, height: 16, pngBytes: MOCK_PNG_16 },
      { width: 32, height: 32, pngBytes: MOCK_PNG_32 },
    ]);
    expect(res.error).toBeNull();
    expect(res.bytes).not.toBeNull();
    if (!res.bytes) return;

    // 6 header + 32 dir + 11 + 13 = 62 bytes
    expect(res.bytes.length).toBe(62);
    const view = new DataView(res.bytes.buffer);

    // ICONDIR: reserved=0, type=1 (ICO), count=2
    expect(view.getUint16(0, true)).toBe(0);
    expect(view.getUint16(2, true)).toBe(1);
    expect(view.getUint16(4, true)).toBe(2);

    // Entry 0 (16x16): offset = 38, size = 11
    expect(res.bytes[6]).toBe(16);
    expect(res.bytes[7]).toBe(16);
    expect(view.getUint32(6 + 8, true)).toBe(MOCK_PNG_16.length);
    expect(view.getUint32(6 + 12, true)).toBe(38);

    // Entry 1 (32x32): offset = 38 + 11 = 49, size = 13
    expect(res.bytes[22]).toBe(32);
    expect(res.bytes[23]).toBe(32);
    expect(view.getUint32(22 + 8, true)).toBe(MOCK_PNG_32.length);
    expect(view.getUint32(22 + 12, true)).toBe(49);

    // Verify embedded PNG headers at exact payload offsets
    expect(Array.from(res.bytes.slice(38, 42))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(Array.from(res.bytes.slice(49, 53))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('rejects empty frames, invalid dimensions, or non-PNG payloads cleanly', () => {
    expect(encodePngFramesToIco([]).error).toMatch(/At least one PNG frame/);
    expect(
      encodePngFramesToIco([{ width: 512, height: 512, pngBytes: MOCK_PNG_16 }]).error,
    ).toMatch(/between 1 and 256/);
    expect(
      encodePngFramesToIco([{ width: 16, height: 16, pngBytes: new Uint8Array([1, 2, 3]) }]).error,
    ).toMatch(/missing a valid PNG header/);
  });

  it('builds valid site.webmanifest JSON and HTML <link> snippets', () => {
    const manifestRaw = buildSiteWebmanifest({
      ...DEFAULT_FAVICON_OPTIONS,
      appName: 'Utilix Tools',
      shortName: 'Utilix',
    });
    const parsed = JSON.parse(manifestRaw) as { name: string; icons: { sizes: string }[] };
    expect(parsed.name).toBe('Utilix Tools');
    expect(parsed.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512']);

    const links = buildFaviconHtmlLinks('#0f172a');
    expect(links).toContain('href="/apple-touch-icon.png"');
    expect(links).toContain('content="#0f172a"');
  });
});
