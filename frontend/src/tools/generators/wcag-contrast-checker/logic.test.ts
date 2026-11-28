import { describe, expect, it } from 'vitest';
import {
  evaluateWcagContrast,
  formatContrastRatio,
  getContrastRatio,
  getRelativeLuminance,
  suggestAccessibleShade,
} from './logic';

describe('wcag-contrast-checker logic', () => {
  it('calculates exact WCAG 2.1 relative luminance and 21:1 / 1:1 boundary ratios', () => {
    expect(getRelativeLuminance({ r: 0, g: 0, b: 0 })).toBe(0);
    expect(getRelativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);

    expect(getContrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 5);
    expect(getContrastRatio({ r: 120, g: 120, b: 120 }, { r: 120, g: 120, b: 120 })).toBe(1);
    expect(formatContrastRatio(21)).toBe('21:1');
    expect(formatContrastRatio(4.499)).toBe('4.49:1');
  });

  it('evaluates AA and AAA thresholds accurately for normal text, large text, and UI components', () => {
    // #767676 on #ffffff is ~4.54:1 (passes AA normal, fails AAA normal)
    const aaPass = evaluateWcagContrast('#767676', '#ffffff');
    expect(aaPass.aaNormal).toBe(true);
    expect(aaPass.aaaNormal).toBe(false);
    expect(aaPass.aaLarge).toBe(true);
    expect(aaPass.aaUiComponents).toBe(true);
    expect(aaPass.overallGrade).toBe('AA');

    // #949494 on #ffffff is ~3.03:1 (passes AA Large & UI, fails AA Normal)
    const largeOnly = evaluateWcagContrast('#949494', '#ffffff');
    expect(largeOnly.aaNormal).toBe(false);
    expect(largeOnly.aaLarge).toBe(true);
    expect(largeOnly.aaUiComponents).toBe(true);
    expect(largeOnly.overallGrade).toBe('AA Large');
    expect(largeOnly.aaSuggestion).not.toBeNull();
    expect(largeOnly.aaSuggestion?.ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('suggests nearest accessible shade or returns null when target ratio is mathematically impossible', () => {
    const suggestion = suggestAccessibleShade(
      { r: 147, g: 197, b: 253 }, // light blue #93c5fd on white fails AA
      { r: 255, g: 255, b: 255 },
      4.5,
    );
    expect(suggestion).not.toBeNull();
    expect(suggestion?.ratio).toBeGreaterThanOrEqual(4.5);

    // Mid-gray #777777 has < 4.7:1 contrast against both black AND white, so 7:1 AAA is impossible
    const impossibleAaa = suggestAccessibleShade(
      { r: 200, g: 200, b: 200 },
      { r: 119, g: 119, b: 119 },
      7.0,
    );
    expect(impossibleAaa).toBeNull();
  });

  it('handles empty or malformed color strings without throwing', () => {
    const invalid = evaluateWcagContrast('not-a-hex', '');
    expect(invalid.ratio).toBeNull();
    expect(invalid.foregroundError).toBeTruthy();
    expect(invalid.backgroundError).toBeTruthy();
    expect(invalid.overallGrade).toBe('Fail');
  });
});
