import { describe, expect, it } from 'vitest';
import {
  buildCroppedFilename,
  clampCropBox,
  cropBoxToPixels,
  fitCropBoxForAspect,
  getOrientedDimensions,
  rotate90Clockwise,
  rotate90CounterClockwise,
} from './logic';

describe('image-cropper logic', () => {
  it('rotates in 90-degree increments and swaps oriented dimensions at 90° and 270°', () => {
    expect(rotate90Clockwise(0)).toBe(90);
    expect(rotate90Clockwise(270)).toBe(0);
    expect(rotate90CounterClockwise(0)).toBe(270);
    expect(rotate90CounterClockwise(90)).toBe(0);

    expect(getOrientedDimensions(1920, 1080, 0)).toEqual({ width: 1920, height: 1080 });
    expect(getOrientedDimensions(1920, 1080, 90)).toEqual({ width: 1080, height: 1920 });
    expect(getOrientedDimensions(1920, 1080, 270)).toEqual({ width: 1080, height: 1920 });
  });

  it('fits centered aspect-ratio crop boxes and preserves pixel ratio when clamping', () => {
    const squareOnLandscape = fitCropBoxForAspect(2000, 1000, '1:1');
    const px = cropBoxToPixels(squareOnLandscape, 2000, 1000);
    expect(Math.abs(px.sw - px.sh)).toBeLessThanOrEqual(1);

    const clamped = clampCropBox({ x: 95, y: 95, width: 50, height: 50 }, 1600, 900, '16:9');
    expect(clamped.x + clamped.width).toBeLessThanOrEqual(100.01);
    expect(clamped.y + clamped.height).toBeLessThanOrEqual(100.01);
    const clampedPx = cropBoxToPixels(clamped, 1600, 900);
    expect(clampedPx.sw / clampedPx.sh).toBeCloseTo(16 / 9, 1);
  });

  it('handles zero/invalid dimensions safely and formats output filenames', () => {
    expect(cropBoxToPixels({ x: 10, y: 10, width: 50, height: 50 }, 0, 0)).toEqual({
      sx: 0,
      sy: 0,
      sw: 0,
      sh: 0,
    });
    expect(buildCroppedFilename('avatar.jpeg', 512, 512, 'image/png')).toBe(
      'avatar-crop-512x512.png',
    );
  });
});
