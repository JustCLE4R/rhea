import { describe, expect, it } from 'vitest';
import {
  buildConvertedFilename,
  encodeRgbaToBmp,
  formatNeedsOpaqueBackground,
  parseHexColor,
} from './logic';

describe('image-format-converter logic', () => {
  it('encodes a valid 24-bit Windows BMP with 4-byte row padding and bottom-up BGR order', () => {
    // 3x2 image: each 24-bit row is 3 * 3 = 9 bytes -> padded to 12 bytes (3 padding bytes)
    // Total size = 54 header + 12 * 2 = 78 bytes
    const rgba = new Uint8Array([
      // Top row (y=0): Red, Green, Blue
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
      // Bottom row (y=1): White, Black, 50% transparent Red
      255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 0,
    ]);

    const res = encodeRgbaToBmp(rgba, 3, 2, 24, { r: 255, g: 255, b: 255 });
    expect(res.error).toBeNull();
    expect(res.bytes).not.toBeNull();
    if (!res.bytes) return;

    const view = new DataView(res.bytes.buffer);
    // Signature 'BM'
    expect(res.bytes[0]).toBe(0x42);
    expect(res.bytes[1]).toBe(0x4d);
    // File size = 78
    expect(view.getUint32(2, true)).toBe(78);
    // Pixel data offset = 54
    expect(view.getUint32(10, true)).toBe(54);
    // DIB width=3, height=2, bitDepth=24
    expect(view.getInt32(18, true)).toBe(3);
    expect(view.getInt32(22, true)).toBe(2);
    expect(view.getUint16(28, true)).toBe(24);

    // First encoded scanline at offset 54 is the BOTTOM row:
    // Pixel (0,1) = White -> B=255, G=255, R=255
    expect(Array.from(res.bytes.slice(54, 57))).toEqual([255, 255, 255]);
    // Pixel (2,1) = 0% alpha Red over White background -> White (255, 255, 255)
    expect(Array.from(res.bytes.slice(60, 63))).toEqual([255, 255, 255]);
    // Padding bytes at 63..65 = 0
    expect(Array.from(res.bytes.slice(63, 66))).toEqual([0, 0, 0]);

    // Second encoded scanline at offset 66 is the TOP row:
    // Pixel (0,0) = Red -> BGR = [0, 0, 255]
    expect(Array.from(res.bytes.slice(66, 69))).toEqual([0, 0, 255]);
  });

  it('encodes a 32-bit BGRA BMP preserving alpha and rejects invalid inputs cleanly', () => {
    const rgba = new Uint8Array([10, 20, 30, 128]);
    const res = encodeRgbaToBmp(rgba, 1, 1, 32);
    expect(res.error).toBeNull();
    expect(res.bytes?.length).toBe(58);
    expect(Array.from(res.bytes?.slice(54, 58) ?? [])).toEqual([30, 20, 10, 128]);

    expect(encodeRgbaToBmp(rgba, 0, 1, 24).error).toMatch(/positive integers/);
    expect(encodeRgbaToBmp(new Uint8Array(2), 2, 2, 24).error).toMatch(/RGBA buffer too short/);
  });

  it('parses hex colors, detects opaque formats, and builds output filenames', () => {
    expect(parseHexColor('#0f8')).toEqual({ r: 0, g: 255, b: 136 });
    expect(parseHexColor('#1e293b')).toEqual({ r: 30, g: 41, b: 59 });
    expect(formatNeedsOpaqueBackground('jpeg')).toBe(true);
    expect(formatNeedsOpaqueBackground('bmp24')).toBe(true);
    expect(formatNeedsOpaqueBackground('bmp32')).toBe(false);
    expect(buildConvertedFilename('icon.svg', 'png')).toBe('icon.png');
  });
});
