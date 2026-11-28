/**
 * Pure TypeScript 24-bit / 32-bit uncompressed Windows BMP encoder, color parser,
 * SVG scale math, and filename helpers for Image Format Converter.
 * No React, no DOM/Canvas APIs, never throws on user input.
 */

export type TargetFormat = 'png' | 'jpeg' | 'webp' | 'bmp24' | 'bmp32';

export interface FormatConvertOptions {
  targetFormat: TargetFormat;
  quality: number;
  backgroundColor: string;
  svgScale: 1 | 2 | 3 | 4;
}

export const DEFAULT_FORMAT_CONVERT_OPTIONS: FormatConvertOptions = {
  targetFormat: 'webp',
  quality: 90,
  backgroundColor: '#ffffff',
  svgScale: 2,
};

export interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

export function parseHexColor(hex: string, fallback: RgbTuple = { r: 255, g: 255, b: 255 }): RgbTuple {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt((clean[0] ?? 'f') + (clean[0] ?? 'f'), 16),
      g: parseInt((clean[1] ?? 'f') + (clean[1] ?? 'f'), 16),
      b: parseInt((clean[2] ?? 'f') + (clean[2] ?? 'f'), 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return fallback;
}

export function formatNeedsOpaqueBackground(target: TargetFormat): boolean {
  return target === 'jpeg' || target === 'bmp24';
}

export function getMimeAndExtension(target: TargetFormat): { mime: string; ext: string } {
  switch (target) {
    case 'png':
      return { mime: 'image/png', ext: 'png' };
    case 'jpeg':
      return { mime: 'image/jpeg', ext: 'jpg' };
    case 'webp':
      return { mime: 'image/webp', ext: 'webp' };
    case 'bmp24':
    case 'bmp32':
      return { mime: 'image/bmp', ext: 'bmp' };
  }
}

export function buildConvertedFilename(originalName: string, target: TargetFormat): string {
  const base = originalName.trim().replace(/\.[^.]+$/, '') || 'image';
  const { ext } = getMimeAndExtension(target);
  return `${base}.${ext}`;
}

export interface BmpEncodeResult {
  bytes: Uint8Array<ArrayBuffer> | null;
  error: string | null;
}

/**
 * Encodes top-down RGBA pixel bytes (`width * height * 4`) into a standard uncompressed
 * Windows BMP (`BITMAPFILEHEADER` 14 B + `BITMAPINFOHEADER` 40 B + bottom-up pixel array).
 *
 * - 24-bit mode composites alpha over `background` and pads each scanline to a 4-byte boundary.
 * - 32-bit mode writes BGRA pixels preserving exact alpha.
 */
export function encodeRgbaToBmp(
  rgba: Uint8Array,
  width: number,
  height: number,
  bitDepth: 24 | 32 = 24,
  background: RgbTuple = { r: 255, g: 255, b: 255 },
): BmpEncodeResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return { bytes: null, error: 'BMP dimensions must be positive integers.' };
  }
  const expectedRgbaLength = width * height * 4;
  if (rgba.length < expectedRgbaLength) {
    return {
      bytes: null,
      error: `RGBA buffer too short: expected ${expectedRgbaLength} bytes, got ${rgba.length}.`,
    };
  }

  const bytesPerPixel = bitDepth === 32 ? 4 : 3;
  const rowStride = bitDepth === 32 ? width * 4 : Math.ceil((width * 3) / 4) * 4;
  const pixelDataSize = rowStride * height;
  const headerSize = 54;
  const fileSize = headerSize + pixelDataSize;

  const buffer = new ArrayBuffer(fileSize);
  const out = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, headerSize, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // Positive = bottom-up DIB
  view.setUint16(26, 1, true); // Planes
  view.setUint16(28, bitDepth, true);
  view.setUint32(30, 0, true); // BI_RGB (uncompressed)
  view.setUint32(34, pixelDataSize, true);
  view.setInt32(38, 2835, true); // ~72 DPI X
  view.setInt32(42, 2835, true); // ~72 DPI Y
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  // Write scanlines bottom-up (BMP row 0 = bottom row of image)
  for (let y = 0; y < height; y += 1) {
    const srcRow = height - 1 - y;
    const dstRowOffset = headerSize + y * rowStride;

    for (let x = 0; x < width; x += 1) {
      const srcIdx = (srcRow * width + x) * 4;
      const r = rgba[srcIdx] ?? 0;
      const g = rgba[srcIdx + 1] ?? 0;
      const b = rgba[srcIdx + 2] ?? 0;
      const a = rgba[srcIdx + 3] ?? 255;

      const dstIdx = dstRowOffset + x * bytesPerPixel;
      if (bitDepth === 32) {
        out[dstIdx] = b;
        out[dstIdx + 1] = g;
        out[dstIdx + 2] = r;
        out[dstIdx + 3] = a;
      } else {
        const alpha = a / 255;
        out[dstIdx] = Math.round(b * alpha + background.b * (1 - alpha));
        out[dstIdx + 1] = Math.round(g * alpha + background.g * (1 - alpha));
        out[dstIdx + 2] = Math.round(r * alpha + background.r * (1 - alpha));
      }
    }
  }

  return { bytes: out, error: null };
}
