import { describe, expect, it } from 'vitest';
import {
  buildCssVariablesExport,
  convertColor,
  generateHarmonyPalette,
  generateRandomColorHex,
  generateShadeScale,
  hexToRgb,
  hslToRgb,
  hsvToRgb,
  oklchToRgb,
  parseColorString,
  rgbToHex,
  rgbToHsl,
  rgbToHsv,
  rgbToOklch,
} from './logic';

describe('color-palette-generator logic', () => {
  it('converts accurately across HEX, RGB, HSL, HSV, and OKLCH', () => {
    const red = hexToRgb('#ff0000');
    expect(red).toEqual({ r: 255, g: 0, b: 0 });
    expect(rgbToHex({ r: 255, g: 0, b: 0 })).toBe('#ff0000');
    expect(hexToRgb('#0f8')).toEqual({ r: 0, g: 255, b: 136 });

    const hsl = rgbToHsl({ r: 255, g: 0, b: 0 });
    expect(hsl).toEqual({ h: 0, s: 100, l: 50 });
    expect(hslToRgb(hsl)).toEqual({ r: 255, g: 0, b: 0 });

    const hsv = rgbToHsv({ r: 0, g: 128, b: 255 });
    expect(hsv.h).toBeCloseTo(210, 0);
    expect(hsv.v).toBe(100);
    const roundTripHsv = hsvToRgb(hsv);
    expect(Math.abs(roundTripHsv.g - 128)).toBeLessThanOrEqual(1);

    const oklch = rgbToOklch({ r: 99, g: 102, b: 241 });
    expect(oklch.l).toBeGreaterThan(0.5);
    expect(oklch.c).toBeGreaterThan(0.15);
    const roundTripOklch = oklchToRgb(oklch);
    expect(Math.abs(roundTripOklch.r - 99)).toBeLessThanOrEqual(2);
    expect(Math.abs(roundTripOklch.g - 102)).toBeLessThanOrEqual(2);
    expect(Math.abs(roundTripOklch.b - 241)).toBeLessThanOrEqual(2);
  });

  it('parses HEX, RGB, HSL, HSV, and OKLCH strings and rejects malformed inputs cleanly', () => {
    expect(parseColorString('#6366f1').rgb).toEqual({ r: 99, g: 102, b: 241 });
    expect(parseColorString('rgb(99, 102, 241)').rgb).toEqual({ r: 99, g: 102, b: 241 });
    expect(parseColorString('hsl(0, 100%, 50%)').rgb).toEqual({ r: 255, g: 0, b: 0 });
    expect(parseColorString('hsv(120, 100%, 100%)').rgb).toEqual({ r: 0, g: 255, b: 0 });
    expect(parseColorString('oklch(0.628 0.2577 29.2)').error).toBeNull();
    expect(parseColorString('oklch(62.8% 0.25 29.2)').error).toBeNull();

    expect(parseColorString('').error).toBeTruthy();
    expect(parseColorString('rgb(999, 0, 0)').error).toMatch(/between 0 and 255/);
    expect(parseColorString('not-a-color').error).toMatch(/Unrecognized/);
  });

  it('generates harmonious palettes and an 11-stop 50–950 shade scale', () => {
    const base = { r: 99, g: 102, b: 241 };
    expect(generateHarmonyPalette(base, 'complementary')).toHaveLength(2);
    expect(generateHarmonyPalette(base, 'analogous')).toHaveLength(5);
    expect(generateHarmonyPalette(base, 'triadic')).toHaveLength(3);
    expect(generateHarmonyPalette(base, 'split-complementary')).toHaveLength(3);
    expect(generateHarmonyPalette(base, 'monochromatic')).toHaveLength(5);

    const shades = generateShadeScale(base);
    expect(shades).toHaveLength(11);
    expect(shades[0]?.label).toBe('50');
    expect(shades[0]?.isLight).toBe(true);
    expect(shades[10]?.label).toBe('950');
    expect(shades[10]?.isLight).toBe(false);

    const css = buildCssVariablesExport('Brand Accent!', shades, generateHarmonyPalette(base, 'triadic'), 'oklch');
    expect(css).toContain('--color-brand-accent-50: oklch(');
    expect(css).toContain('--color-brand-accent-950: oklch(');
  });

  it('supports deterministic RandomSource injection and convertColor summaries', () => {
    const hex = generateRandomColorHex((buf) => {
      buf[0] = 0x12;
      buf[1] = 0x34;
      buf[2] = 0x56;
    });
    expect(hex).toBe('#123456');
    const summary = convertColor({ r: 255, g: 255, b: 255 });
    expect(summary.isLight).toBe(true);
    expect(summary.hex).toBe('#ffffff');
  });
});
