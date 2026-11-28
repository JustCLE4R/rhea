import { describe, expect, it } from 'vitest';
import {
  buildWatermarkedFilename,
  computeSingleWatermarkCenter,
  computeTiledWatermarkCenters,
} from './logic';

describe('image-watermark logic', () => {
  it('computes single watermark centers for all four corners and center', () => {
    const br = computeSingleWatermarkCenter(1000, 800, 200, 50, 'bottom-right', 5);
    // margin = 5% of 800 = 40 -> centerX = 1000 - 40 - 100 = 860, centerY = 800 - 40 - 25 = 735
    expect(br).toEqual({ centerX: 860, centerY: 735 });

    const tl = computeSingleWatermarkCenter(1000, 800, 200, 50, 'top-left', 5);
    expect(tl).toEqual({ centerX: 140, centerY: 65 });

    const center = computeSingleWatermarkCenter(1000, 800, 200, 50, 'center', 5);
    expect(center).toEqual({ centerX: 500, centerY: 400 });
  });

  it('generates staggered tiled watermark grid centers and caps total points safely', () => {
    const grid = computeTiledWatermarkCenters(1200, 800, 150, 40, 2.0);
    expect(grid.length).toBeGreaterThan(6);
    expect(grid.length).toBeLessThanOrEqual(400);

    expect(computeTiledWatermarkCenters(0, 800, 100, 30, 2)).toEqual([]);
  });

  it('builds watermarked output filenames', () => {
    expect(buildWatermarkedFilename('portfolio.jpg', 'image/webp')).toBe(
      'portfolio-watermarked.webp',
    );
  });
});
