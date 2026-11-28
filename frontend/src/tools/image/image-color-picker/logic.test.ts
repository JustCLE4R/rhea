import { describe, expect, it } from 'vitest';
import { extractDominantPalette, formatSampledPixel } from './logic';

describe('image-color-picker logic', () => {
  it('formats sampled RGBA pixels into HEX, RGB, HSL, and contrast luminance flags', () => {
    const sample = formatSampledPixel(255, 0, 128, 255);
    expect(sample.hex).toBe('#ff0080');
    expect(sample.rgbCss).toBe('rgb(255, 0, 128)');
    expect(sample.hslCss).toBe('hsl(330, 100%, 50%)');
    expect(sample.isLight).toBe(true);

    const dark = formatSampledPixel(15, 23, 42);
    expect(dark.isLight).toBe(false);
  });

  it('extracts dominant colors via median-cut quantization sorted by population', () => {
    // 60 red pixels, 30 blue pixels, 10 green pixels, 10 transparent pixels
    const pixels: number[] = [];
    for (let i = 0; i < 60; i += 1) pixels.push(240, 20, 20, 255);
    for (let i = 0; i < 30; i += 1) pixels.push(20, 40, 240, 255);
    for (let i = 0; i < 10; i += 1) pixels.push(20, 220, 40, 255);
    for (let i = 0; i < 10; i += 1) pixels.push(0, 0, 0, 0); // transparent, ignored

    const palette = extractDominantPalette(new Uint8Array(pixels), 6);
    expect(palette.length).toBe(3);
    expect(palette[0]?.hex).toBe('#f01414');
    expect(palette[0]?.percentage).toBe(60);
    expect(palette[1]?.hex).toBe('#1428f0');
    expect(palette[1]?.percentage).toBe(30);
    expect(palette[2]?.hex).toBe('#14dc28');
    expect(palette[2]?.percentage).toBe(10);
  });

  it('handles solid single-color and empty/fully-transparent buffers cleanly', () => {
    const solid = new Uint8Array([100, 150, 200, 255, 100, 150, 200, 255]);
    const single = extractDominantPalette(solid, 8);
    expect(single).toHaveLength(1);
    expect(single[0]?.hex).toBe('#6496c8');

    expect(extractDominantPalette(new Uint8Array(0))).toEqual([]);
    expect(extractDominantPalette(new Uint8Array([255, 0, 0, 0]))).toEqual([]);
  });
});
