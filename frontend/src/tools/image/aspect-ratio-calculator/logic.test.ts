import { describe, expect, it } from 'vitest';
import {
  analyzeAspectRatio,
  gcd,
  solveProportionalHeight,
  solveProportionalWidth,
} from './logic';

describe('aspect-ratio-calculator logic', () => {
  it('reduces dimensions via GCD and computes CSS aspect-ratio and megapixels', () => {
    expect(gcd(1920, 1080)).toBe(120);
    const hd = analyzeAspectRatio(1920, 1080);
    expect(hd.error).toBeNull();
    expect(hd.ratioLabel).toBe('16:9');
    expect(hd.orientation).toBe('landscape');
    expect(hd.megapixels).toBe(2.07);
    expect(hd.cssRule).toBe('aspect-ratio: 16 / 9;');
    expect(hd.paddingBottomPercent).toBe('56.25%');

    const square = analyzeAspectRatio(1080, 1080);
    expect(square.ratioLabel).toBe('1:1');
    expect(square.orientation).toBe('square');
  });

  it('solves proportional missing height and width when locking a ratio', () => {
    expect(solveProportionalHeight(16, 9, 1280)).toBe(720);
    expect(solveProportionalWidth(16, 9, 2160)).toBe(3840);
    expect(solveProportionalHeight(0, 9, 1280)).toBeNull();
    expect(solveProportionalWidth(16, -9, 720)).toBeNull();
  });

  it('returns actionable validation errors for zero, negative, or NaN dimensions', () => {
    expect(analyzeAspectRatio(0, 1080).error).toMatch(/positive numbers/);
    expect(analyzeAspectRatio(-400, 300).error).toMatch(/positive numbers/);
    expect(analyzeAspectRatio(Number.NaN, 300).error).toMatch(/positive numbers/);
  });
});
