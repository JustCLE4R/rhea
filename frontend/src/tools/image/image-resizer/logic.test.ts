import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RESIZE_OPTIONS,
  buildResizedFilename,
  compareByteSizes,
  computeProportionalHeight,
  computeProportionalWidth,
  resolveTargetDimensions,
} from './logic';

describe('image-resizer logic', () => {
  it('computes proportional width and height when locking aspect ratio', () => {
    expect(computeProportionalHeight(1920, 1080, 960)).toBe(540);
    expect(computeProportionalWidth(1920, 1080, 540)).toBe(960);
    expect(computeProportionalHeight(0, 1080, 500)).toBe(1);
  });

  it('resolves exact pixel dimensions and percentage scaling with boundary checks', () => {
    expect(
      resolveTargetDimensions(2000, 1000, {
        ...DEFAULT_RESIZE_OPTIONS,
        mode: 'percentage',
        percentage: 25,
      }),
    ).toEqual({ width: 500, height: 250, error: null });

    expect(
      resolveTargetDimensions(2000, 1000, {
        ...DEFAULT_RESIZE_OPTIONS,
        mode: 'dimensions',
        width: 800,
        height: 400,
      }),
    ).toEqual({ width: 800, height: 400, error: null });

    expect(
      resolveTargetDimensions(2000, 1000, {
        ...DEFAULT_RESIZE_OPTIONS,
        mode: 'dimensions',
        width: 0,
        height: 400,
      }).error,
    ).toMatch(/at least 1 px/);

    expect(
      resolveTargetDimensions(4000, 4000, {
        ...DEFAULT_RESIZE_OPTIONS,
        mode: 'percentage',
        percentage: 300,
      }).error,
    ).toMatch(/exceeds the maximum 8192/);
  });

  it('formats output filenames and byte-size deltas', () => {
    expect(buildResizedFilename('hero.banner.png', 1200, 630, 'image/webp')).toBe(
      'hero.banner-1200x630.webp',
    );
    expect(buildResizedFilename('', 100, 100, 'image/jpeg')).toBe('image-100x100.jpg');

    const smaller = compareByteSizes(100_000, 35_000);
    expect(smaller.percentChange).toBe(-65);
    expect(smaller.summaryLabel).toBe('-65% smaller');

    const larger = compareByteSizes(10_000, 12_500);
    expect(larger.percentChange).toBe(25);
    expect(larger.summaryLabel).toBe('+25% larger');
  });
});
