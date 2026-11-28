import { describe, expect, it } from 'vitest';
import {
  aggregateBatchCompression,
  buildCompressedFilename,
  calculateCompressionStats,
  computeCappedDimensions,
  resolveCompressionMime,
} from './logic';

describe('image-compressor logic', () => {
  it('resolves output MIME type from original file MIME or explicit override', () => {
    expect(resolveCompressionMime('image/jpeg', 'original')).toBe('image/jpeg');
    expect(resolveCompressionMime('image/png', 'original')).toBe('image/png');
    expect(resolveCompressionMime('image/unknown', 'original')).toBe('image/webp');
    expect(resolveCompressionMime('image/png', 'image/jpeg')).toBe('image/jpeg');
  });

  it('caps maximum dimension proportionally without upscaling smaller images', () => {
    expect(computeCappedDimensions(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(computeCappedDimensions(1200, 800, 1920)).toEqual({ width: 1200, height: 800 });
    expect(computeCappedDimensions(1200, 800, 0)).toEqual({ width: 1200, height: 800 });
    expect(computeCappedDimensions(0, 800, 1000)).toEqual({ width: 0, height: 0 });
  });

  it('computes single and batch compression savings accurately', () => {
    const stats = calculateCompressionStats(500_000, 125_000);
    expect(stats.savedBytes).toBe(375_000);
    expect(stats.savedPercent).toBe(75);
    expect(stats.isSmaller).toBe(true);

    const batch = aggregateBatchCompression([
      { originalBytes: 400_000, compressedBytes: 100_000 },
      { originalBytes: 600_000, compressedBytes: 200_000 },
    ]);
    expect(batch).toEqual({
      totalOriginal: 1_000_000,
      totalCompressed: 300_000,
      savedPercent: 70,
    });

    expect(buildCompressedFilename('vacation.JPG', 'image/webp')).toBe('vacation-compressed.webp');
  });
});
