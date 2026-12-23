import { describe, expect, it } from 'vitest';
import { imageFileProblem, mimeForKind, sniffImageKind, sniffImageSize, type ImageFileRules } from './image-input';

const png = (width: number, height: number) => {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};

const text = (value: string) => Array.from(value, (char) => char.charCodeAt(0));

/** An ISO base media file header: an `ftyp` box with the given brands, then (optionally) an `ispe` box. */
function iso(majorBrand: string, compatible: string[], extents: { width: number; height: number }[] = []): Uint8Array {
  const ftypSize = 16 + compatible.length * 4;
  const bytes = new Uint8Array(ftypSize + 8 + extents.length * 20 + 16);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, ftypSize);
  bytes.set(text('ftyp'), 4);
  bytes.set(text(majorBrand), 8);
  compatible.forEach((brand, index) => bytes.set(text(brand), 16 + index * 4));
  let at = ftypSize + 8;
  for (const extent of extents) {
    view.setUint32(at, 20);
    bytes.set(text('ispe'), at + 4);
    view.setUint32(at + 12, extent.width);
    view.setUint32(at + 16, extent.height);
    at += 20;
  }
  return bytes;
}

describe('sniffImageSize', () => {
  it('reads PNG, GIF, BMP, WebP and JPEG sizes from headers', () => {
    expect(sniffImageSize(png(640, 480))).toEqual({ width: 640, height: 480 });
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x20, 0x01, 0x10, 0x00, 0, 0]);
    expect(sniffImageSize(gif)).toEqual({ width: 288, height: 16 });
    const bmp = new Uint8Array(30);
    bmp.set([0x42, 0x4d], 0);
    new DataView(bmp.buffer).setInt32(18, 300, true);
    new DataView(bmp.buffer).setInt32(22, -200, true);
    expect(sniffImageSize(bmp)).toEqual({ width: 300, height: 200 });
    const webpX = new Uint8Array(32);
    webpX.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 0);
    webpX.set([99, 0, 0], 24);
    webpX.set([49, 0, 0], 27);
    expect(sniffImageSize(webpX)).toEqual({ width: 100, height: 50 });
    const webpL = new Uint8Array(32);
    webpL.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c], 0);
    const bits = 199 | (99 << 14);
    webpL.set([bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255], 21);
    expect(sniffImageSize(webpL)).toEqual({ width: 200, height: 100 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0, 0, 0]);
    expect(sniffImageSize(jpeg)).toEqual({ width: 640, height: 480 });
  });

  it('returns null for unknown, truncated and empty data', () => {
    expect(sniffImageSize(new Uint8Array())).toBeNull();
    expect(sniffImageSize(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeNull();
    expect(sniffImageSize(png(1, 1).subarray(0, 10))).toBeNull();
    expect(sniffImageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    const webpOther = new Uint8Array(32);
    webpOther.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x41, 0x4c, 0x50, 0x48], 0);
    expect(sniffImageSize(webpOther)).toBeNull();
  });

  it('reads AVIF and HEIC sizes from the largest ispe box, and returns null without one', () => {
    expect(sniffImageSize(iso('avif', ['mif1'], [{ width: 4032, height: 3024 }]))).toEqual({ width: 4032, height: 3024 });
    // A HEIC file lists a thumbnail's extents too; the picture itself is the largest.
    expect(sniffImageSize(iso('heic', ['mif1', 'heic'], [{ width: 320, height: 240 }, { width: 4000, height: 3000 }, { width: 512, height: 512 }]))).toEqual({ width: 4000, height: 3000 });
    expect(sniffImageSize(iso('heic', ['mif1']))).toBeNull();
    expect(sniffImageSize(iso('heic', ['mif1'], [{ width: 0, height: 10 }]))).toBeNull();
  });
});

describe('sniffImageKind', () => {
  it('recognises each format from its first bytes, whatever the file is called', () => {
    expect(sniffImageKind(png(1, 1))).toBe('png');
    expect(sniffImageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]))).toBe('jpeg');
    expect(sniffImageKind(new Uint8Array([...text('GIF89a'), 1, 0, 1, 0]))).toBe('gif');
    expect(sniffImageKind(new Uint8Array([...text('RIFF'), 0, 0, 0, 0, ...text('WEBPVP8 ')]))).toBe('webp');
    const bmp = new Uint8Array(30);
    bmp.set(text('BM'), 0);
    new DataView(bmp.buffer).setUint32(14, 40, true);
    expect(sniffImageKind(bmp)).toBe('bmp');
  });

  it('tells AVIF from HEIC by the brands, and treats a plain HEIF container as HEIC', () => {
    expect(sniffImageKind(iso('avif', ['mif1', 'miaf']))).toBe('avif');
    expect(sniffImageKind(iso('mif1', ['avif', 'miaf']))).toBe('avif');
    expect(sniffImageKind(iso('heic', ['mif1', 'heic']))).toBe('heic');
    expect(sniffImageKind(iso('mif1', ['heix']))).toBe('heic');
    expect(sniffImageKind(iso('msf1', []))).toBe('heic');
    expect(sniffImageKind(iso('isom', ['mp41']))).toBeNull();
    expect(sniffImageKind(iso('qt  ', []))).toBeNull();
  });

  it('returns null for things that are not pictures', () => {
    expect(sniffImageKind(new Uint8Array())).toBeNull();
    expect(sniffImageKind(new Uint8Array(text('hello world, this is a text file')))).toBeNull();
    expect(sniffImageKind(new Uint8Array(text('%PDF-1.7 not a picture')))).toBeNull();
    expect(sniffImageKind(png(1, 1).subarray(0, 4))).toBeNull();
    // "BM" alone is not enough: a text file that starts with it is not a bitmap.
    const notBmp = new Uint8Array(30);
    notBmp.set(text('BMW'), 0);
    expect(sniffImageKind(notBmp)).toBeNull();
  });

  it('maps every kind to a MIME type', () => {
    expect(mimeForKind('png')).toBe('image/png');
    expect(mimeForKind('jpeg')).toBe('image/jpeg');
    expect(mimeForKind('heic')).toBe('image/heic');
    expect(mimeForKind('avif')).toBe('image/avif');
  });
});

describe('imageFileProblem', () => {
  const rules: ImageFileRules = {
    types: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'],
    typeLabel: 'a PNG, JPEG, WebP, GIF or BMP picture',
    noun: 'a background picture',
    maxBytes: 25 * 1024 * 1024,
    maxPixels: 50_000_000,
  };

  it('checks type, bytes and pixels at both ends of each cap', () => {
    const ok = { name: 'a.png', type: 'image/png', size: 1000 };
    expect(imageFileProblem(ok, { width: 100, height: 100 }, rules)).toBeNull();
    expect(imageFileProblem({ ...ok, type: 'image/svg+xml' }, { width: 1, height: 1 }, rules)).toContain('not a PNG');
    expect(imageFileProblem({ ...ok, type: '' }, { width: 1, height: 1 }, rules)).toContain('not a PNG');
    expect(imageFileProblem({ ...ok, size: rules.maxBytes }, { width: 1, height: 1 }, rules)).toBeNull();
    expect(imageFileProblem({ ...ok, size: rules.maxBytes + 1 }, { width: 1, height: 1 }, rules)).toContain('MB');
    expect(imageFileProblem({ ...ok, size: 0 }, { width: 1, height: 1 }, rules)).toContain('empty');
    expect(imageFileProblem(ok, null, rules)).toContain('could not be read');
    expect(imageFileProblem(ok, { width: 0, height: 10 }, rules)).toContain('could not be read');
    expect(imageFileProblem(ok, { width: 5000, height: rules.maxPixels / 5000 }, rules)).toBeNull();
    expect(imageFileProblem(ok, { width: 5000, height: rules.maxPixels / 5000 + 1 }, rules)).toContain('MP');
  });

  it('words the messages with the tool\u2019s own label and noun', () => {
    const photo: ImageFileRules = { ...rules, typeLabel: 'a picture this tool can open', noun: 'a photo' };
    expect(imageFileProblem({ name: 'x.pdf', type: 'application/pdf', size: 10 }, null, photo)).toBe('x.pdf is not a picture this tool can open.');
    expect(imageFileProblem({ name: 'big.png', type: 'image/png', size: 30 * 1048576 }, null, photo)).toBe('big.png is 30 MB. The limit for a photo is 25 MB.');
    expect(imageFileProblem({ name: 'huge.png', type: 'image/png', size: 1000 }, { width: 10000, height: 6000 }, photo)).toBe('huge.png is 10000 × 6000 px (60.0 MP). The limit is 50 MP; shrink it first.');
  });
});
