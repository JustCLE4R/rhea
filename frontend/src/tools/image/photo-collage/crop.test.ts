import { describe, expect, it } from 'vitest';
import {
  CROP_ASPECTS,
  MAX_ZOOM,
  MIN_CROP,
  clampRect,
  coverRect,
  coverSize,
  cropAspectRatio,
  cropForAspect,
  cropViewLayout,
  fullRect,
  maxZoomLevel,
  panRect,
  rectCentre,
  trimExtents,
  trimRect,
  zoomLevel,
  zoomRect,
  type Rect,
  type Size,
} from './crop';

const source: Size = { width: 2000, height: 1000 };
const inside = (rect: Rect, within: Size = source) => rect.x >= -1e-9 && rect.y >= -1e-9 && rect.x + rect.width <= within.width + 1e-9 && rect.y + rect.height <= within.height + 1e-9;

describe('clampRect', () => {
  it('keeps a valid crop as it is', () => {
    const rect = { x: 100, y: 50, width: 400, height: 300 };
    expect(clampRect(rect, source)).toEqual(rect);
  });

  it('falls back to the whole photo for anything that is not a rectangle', () => {
    for (const value of [undefined, null, 'crop', 12, [], {}, { x: 'a', y: null, width: Number.NaN, height: Number.POSITIVE_INFINITY }]) {
      expect(clampRect(value, source)).toEqual(fullRect(source));
    }
  });

  it('pulls a crop that sticks out back inside the photo', () => {
    const rect = clampRect({ x: 1900, y: -40, width: 400, height: 300 }, source);
    expect(rect).toEqual({ x: 1600, y: 0, width: 400, height: 300 });
    expect(inside(rect)).toBe(true);
  });

  it('limits the size to the photo and to the smallest crop', () => {
    expect(clampRect({ x: 0, y: 0, width: 99999, height: 99999 }, source)).toEqual(fullRect(source));
    const tiny = clampRect({ x: 5, y: 5, width: 0.1, height: -4 }, source);
    expect(tiny.width).toBe(MIN_CROP);
    expect(tiny.height).toBe(MIN_CROP);
  });

  it('copes with a photo smaller than the smallest crop', () => {
    expect(clampRect({ x: 0, y: 0, width: 1, height: 1 }, { width: 5, height: 3 })).toEqual({ x: 0, y: 0, width: 5, height: 3 });
  });
});

describe('cover crops', () => {
  it('finds the largest rectangle of an aspect ratio', () => {
    expect(coverSize(source, 1)).toEqual({ width: 1000, height: 1000 });
    expect(coverSize(source, 2)).toEqual({ width: 2000, height: 1000 });
    const tall = coverSize(source, 0.5);
    expect(tall.width).toBeCloseTo(500, 9);
    expect(tall.height).toBe(1000);
    const wide = coverSize({ width: 1000, height: 1000 }, 4);
    expect(wide).toEqual({ width: 1000, height: 250 });
  });

  it('uses the photo’s own ratio for a bad aspect', () => {
    for (const aspect of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(coverSize(source, aspect)).toEqual({ width: 2000, height: 1000 });
  });

  it('centres a cover crop on the photo by default', () => {
    expect(coverRect(source, 1)).toEqual({ x: 500, y: 0, width: 1000, height: 1000 });
  });

  it('centres on a point but never leaves the photo', () => {
    expect(coverRect(source, 1, { x: 200, y: 500 })).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
    expect(coverRect(source, 1, { x: 1900, y: 500 })).toEqual({ x: 1000, y: 0, width: 1000, height: 1000 });
    expect(coverRect(source, 1, { x: 1200, y: 500 }).x).toBe(700);
    expect(coverRect(source, 1, { x: Number.NaN, y: Number.NaN })).toEqual({ x: 500, y: 0, width: 1000, height: 1000 });
  });

  it('keeps the requested ratio', () => {
    const rect = coverRect({ width: 1500, height: 2000 }, 16 / 9);
    expect(rect.width / rect.height).toBeCloseTo(16 / 9, 9);
    expect(inside(rect, { width: 1500, height: 2000 })).toBe(true);
  });

  it('never goes below the smallest crop, even for an extreme ratio', () => {
    const rect = coverRect({ width: 100, height: 100 }, 1 / 128);
    expect(rect.width).toBeGreaterThanOrEqual(MIN_CROP);
    expect(inside(rect, { width: 100, height: 100 })).toBe(true);
  });

  it('finds the centre of a crop', () => {
    expect(rectCentre({ x: 10, y: 20, width: 100, height: 40 })).toEqual({ x: 60, y: 40 });
  });
});

describe('panning', () => {
  const crop = { x: 400, y: 100, width: 600, height: 300 };

  it('moves the crop', () => {
    expect(panRect(crop, source, 50, -30)).toEqual({ x: 450, y: 70, width: 600, height: 300 });
  });

  it('stops at every edge of the photo', () => {
    expect(panRect(crop, source, -9999, -9999)).toEqual({ x: 0, y: 0, width: 600, height: 300 });
    expect(panRect(crop, source, 9999, 9999)).toEqual({ x: 1400, y: 700, width: 600, height: 300 });
  });

  it('ignores a bad movement', () => {
    expect(panRect(crop, source, Number.NaN, Number.POSITIVE_INFINITY)).toEqual(crop);
  });

  it('cannot pan a crop that is the whole photo', () => {
    expect(panRect(fullRect(source), source, 100, 100)).toEqual(fullRect(source));
  });
});

describe('zooming', () => {
  const whole = fullRect(source);

  it('reports 1 for the largest crop and more as it shrinks', () => {
    expect(zoomLevel(whole, source)).toBe(1);
    expect(zoomLevel({ x: 0, y: 0, width: 1000, height: 500 }, source)).toBe(2);
    expect(zoomLevel({ x: 0, y: 0, width: 0, height: 0 }, source)).toBe(1);
  });

  it('zooms about the middle and keeps the aspect ratio', () => {
    const zoomed = zoomRect(whole, source, 2);
    expect(zoomed).toEqual({ x: 500, y: 250, width: 1000, height: 500 });
    expect(zoomLevel(zoomed, source)).toBeCloseTo(2, 9);
  });

  it('keeps the anchored point still', () => {
    // The point 25% across and 75% down the crop stays at the same place in the photo.
    const before = { x: 200, y: 100, width: 800, height: 400 };
    const anchor = { x: 0.25, y: 0.75 };
    const pointX = before.x + before.width * anchor.x;
    const pointY = before.y + before.height * anchor.y;
    const after = zoomRect(before, source, 4, anchor);
    expect(after.x + after.width * anchor.x).toBeCloseTo(pointX, 6);
    expect(after.y + after.height * anchor.y).toBeCloseTo(pointY, 6);
    expect(inside(after)).toBe(true);
  });

  it('stays inside the photo when the anchor is near an edge', () => {
    const after = zoomRect({ x: 1600, y: 800, width: 400, height: 200 }, source, 8, { x: 1, y: 1 });
    expect(inside(after)).toBe(true);
  });

  it('clamps the zoom between 1 and the most the crop allows', () => {
    expect(zoomRect({ x: 0, y: 0, width: 500, height: 250 }, source, 0.2)).toEqual(whole);
    const deep = zoomRect(whole, source, 1000);
    expect(deep.width).toBeCloseTo(2000 / MAX_ZOOM, 9);
    expect(maxZoomLevel(whole, source)).toBe(MAX_ZOOM);
  });

  it('allows less zoom on a small photo so a crop is never under the smallest size', () => {
    const small = { width: 40, height: 30 };
    const max = maxZoomLevel(fullRect(small), small);
    expect(max).toBeCloseTo(3.75, 9);
    const deep = zoomRect(fullRect(small), small, 100);
    expect(deep.height).toBeGreaterThanOrEqual(MIN_CROP - 1e-9);
  });

  it('is undone by zooming back to 1', () => {
    const zoomed = zoomRect(whole, source, 5, { x: 0.3, y: 0.6 });
    expect(zoomRect(zoomed, source, 1, { x: 0.3, y: 0.6 })).toEqual(whole);
  });

  it('leaves the crop alone for a bad zoom or an empty crop', () => {
    const crop = { x: 10, y: 10, width: 500, height: 250 };
    expect(zoomRect(crop, source, Number.NaN)).toBe(crop);
    const empty = { x: 0, y: 0, width: 0, height: 0 };
    expect(zoomRect(empty, source, 2)).toBe(empty);
  });
});

describe('aspect presets', () => {
  it('offers Free, Original and five fixed shapes', () => {
    expect(CROP_ASPECTS.map((item) => item.id)).toEqual(['free', 'original', '1:1', '4:5', '3:2', '16:9', '9:16']);
  });

  it('gives each preset its ratio, null for Free, and the photo’s own for Original', () => {
    expect(cropAspectRatio('free', source)).toBeNull();
    expect(cropAspectRatio('original', source)).toBe(2);
    expect(cropAspectRatio('1:1', source)).toBe(1);
    expect(cropAspectRatio('4:5', source)).toBeCloseTo(0.8, 9);
    expect(cropAspectRatio('3:2', source)).toBeCloseTo(1.5, 9);
    expect(cropAspectRatio('16:9', source)).toBeCloseTo(16 / 9, 9);
    expect(cropAspectRatio('9:16', source)).toBeCloseTo(9 / 16, 9);
  });

  it('crops to a new ratio around the middle of the current crop', () => {
    const crop = { x: 1200, y: 100, width: 600, height: 300 };
    const square = cropForAspect(crop, source, 1);
    expect(square.width / square.height).toBeCloseTo(1, 9);
    expect(square.width).toBe(1000);
    // Centred on x = 1500, so it spans 1000–2000 (clamped at the right edge).
    expect(square.x).toBe(1000);
    expect(inside(square)).toBe(true);
  });

  it('keeps every preset inside the photo, for wide and tall photos', () => {
    for (const photo of [source, { width: 1000, height: 3000 }, { width: 640, height: 640 }]) {
      for (const item of CROP_ASPECTS) {
        const ratio = cropAspectRatio(item.id, photo);
        if (ratio === null) continue;
        const rect = cropForAspect(fullRect(photo), photo, ratio);
        expect(inside(rect, photo)).toBe(true);
        expect(rect.width / rect.height).toBeCloseTo(ratio, 6);
      }
    }
  });
});

describe('trimming a side', () => {
  const photo: Size = { width: 1000, height: 800 };
  const noFlip = { x: false, y: false };
  const limits = { min: 16, max: 16384 };
  // A crop in the middle of the photo shown in a frame twice its size: 0.5 photo pixels per frame unit.
  const crop = { x: 200, y: 100, width: 400, height: 300 };
  const frame = { width: 800, height: 600 };

  it('trims the right side: the crop gets narrower on its right', () => {
    const result = trimRect(crop, photo, frame, noFlip, 'right', 600, limits);
    expect(result.extent).toBe(600);
    expect(result.crop).toEqual({ x: 200, y: 100, width: 300, height: 300 });
  });

  it('trims the left side: the right edge of the crop stays', () => {
    const result = trimRect(crop, photo, frame, noFlip, 'left', 600, limits);
    expect(result.crop).toEqual({ x: 300, y: 100, width: 300, height: 300 });
  });

  it('trims the top and the bottom', () => {
    expect(trimRect(crop, photo, frame, noFlip, 'bottom', 400, limits).crop).toEqual({ x: 200, y: 100, width: 400, height: 200 });
    expect(trimRect(crop, photo, frame, noFlip, 'top', 400, limits).crop).toEqual({ x: 200, y: 200, width: 400, height: 200 });
  });

  it('keeps the scale: photo pixels per frame unit do not change', () => {
    const result = trimRect(crop, photo, frame, noFlip, 'right', 500, limits);
    expect(result.crop.width / result.extent).toBeCloseTo(0.5, 9);
  });

  it('grows back out to the photo’s edge and no further', () => {
    const grown = trimRect(crop, photo, frame, noFlip, 'right', 5000, limits);
    // 400 photo pixels are left to the right of the crop (600 to 1000): 800 more frame units.
    expect(grown.crop).toEqual({ x: 200, y: 100, width: 800, height: 300 });
    expect(grown.extent).toBe(1600);
    const leftGrown = trimRect(crop, photo, frame, noFlip, 'left', 5000, limits);
    expect(leftGrown.crop).toEqual({ x: 0, y: 100, width: 600, height: 300 });
    expect(leftGrown.extent).toBe(1200);
  });

  it('maps the side the user sees to the opposite crop side when flipped', () => {
    // Flipped horizontally, the visible right side shows the crop's left edge.
    const flippedX = trimRect(crop, photo, frame, { x: true, y: false }, 'right', 600, limits);
    expect(flippedX.crop).toEqual({ x: 300, y: 100, width: 300, height: 300 });
    const flippedY = trimRect(crop, photo, frame, { x: false, y: true }, 'bottom', 400, limits);
    expect(flippedY.crop).toEqual({ x: 200, y: 200, width: 400, height: 200 });
    // A flip on the other axis changes nothing.
    expect(trimRect(crop, photo, frame, { x: false, y: true }, 'right', 600, limits).crop).toEqual({ x: 200, y: 100, width: 300, height: 300 });
  });

  it('stops at the frame’s smallest size', () => {
    const result = trimRect(crop, photo, frame, noFlip, 'right', 1, limits);
    expect(result.extent).toBe(MIN_CROP / 0.5);
    expect(result.crop.width).toBeCloseTo(MIN_CROP, 9);
    const strict = trimRect(crop, photo, frame, noFlip, 'right', 1, { min: 100, max: 16384 });
    expect(strict.extent).toBe(100);
  });

  it('stops at the frame’s largest size', () => {
    expect(trimRect(crop, photo, frame, noFlip, 'right', 5000, { min: 16, max: 1000 }).extent).toBe(1000);
  });

  it('does nothing for a bad request or an empty frame', () => {
    expect(trimRect(crop, photo, frame, noFlip, 'right', Number.NaN, limits)).toEqual({ crop, extent: 800 });
    expect(trimRect(crop, photo, { width: 0, height: 0 }, noFlip, 'right', 100, limits)).toEqual({ crop, extent: 0 });
    expect(trimRect({ ...crop, width: 0 }, photo, frame, noFlip, 'right', 100, limits).crop.width).toBe(0);
    // The limits leave no room: nothing moves.
    expect(trimRect(crop, photo, frame, noFlip, 'right', 700, { min: 900, max: 800 })).toEqual({ crop, extent: 800 });
  });

  describe('the extents a side can take', () => {
    it('are the smallest the frame and crop allow and the largest the photo’s edge allows, for each side', () => {
      // 0.5 photo pixels per frame unit. Beyond the crop there are 400 photo pixels to the right and below, 200 to the left, 100 above.
      expect(trimExtents(crop, photo, frame, noFlip, 'right', limits)).toEqual({ min: 16, max: 1600 });
      expect(trimExtents(crop, photo, frame, noFlip, 'left', limits)).toEqual({ min: 16, max: 1200 });
      expect(trimExtents(crop, photo, frame, noFlip, 'bottom', limits)).toEqual({ min: 16, max: 1400 });
      expect(trimExtents(crop, photo, frame, noFlip, 'top', limits)).toEqual({ min: 16, max: 800 });
    });

    it('follow a flip: the visible right side reaches for the crop’s left edge', () => {
      expect(trimExtents(crop, photo, frame, { x: true, y: false }, 'right', limits)).toEqual({ min: 16, max: 1200 });
      expect(trimExtents(crop, photo, frame, { x: false, y: true }, 'top', limits)).toEqual({ min: 16, max: 1400 });
    });

    it('are held in by the frame’s own limits', () => {
      expect(trimExtents(crop, photo, frame, noFlip, 'right', { min: 100, max: 1000 })).toEqual({ min: 100, max: 1000 });
      // A crop of at least MIN_CROP photo pixels is the smallest, however low the frame limit goes.
      expect(trimExtents(crop, photo, frame, noFlip, 'right', { min: 1, max: 16384 }).min).toBe(MIN_CROP / 0.5);
    });

    it('are the same one extent for a side that cannot move', () => {
      expect(trimExtents(crop, photo, frame, noFlip, 'right', { min: 900, max: 800 })).toEqual({ min: 800, max: 800 });
      expect(trimExtents(crop, photo, { width: 0, height: 0 }, noFlip, 'right', limits)).toEqual({ min: 0, max: 0 });
    });

    it('agree with trimRect for any extent asked of it', () => {
      for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        for (const flip of [noFlip, { x: true, y: true }]) {
          const range = trimExtents(crop, photo, frame, flip, side, limits);
          for (const extent of [-50, 0, 10, 16, 100, 450, 800, 1199, 1201, 1650, 90000]) {
            expect(trimRect(crop, photo, frame, flip, side, extent, limits).extent).toBe(Math.min(range.max, Math.max(range.min, extent)));
          }
        }
      }
    });
  });
});

describe('cropViewLayout', () => {
  const source: Size = { width: 4000, height: 3000 };

  it('fits the crop window into the viewport and centres it', () => {
    const crop: Rect = { x: 0, y: 0, width: 4000, height: 3000 };
    const layout = cropViewLayout(source, crop, { width: 1000, height: 1000 }, 0.9);
    expect(layout.scale).toBeCloseTo(0.225, 9);
    expect(layout.window.width).toBeCloseTo(900, 9);
    expect(layout.window.height).toBeCloseTo(675, 9);
    expect(layout.window.x).toBeCloseTo(50, 9);
    expect(layout.window.y).toBeCloseTo(162.5, 9);
  });

  it('places the whole photo so that exactly the crop lies under the window', () => {
    const crop: Rect = { x: 1000, y: 600, width: 2000, height: 1500 };
    const layout = cropViewLayout(source, crop, { width: 800, height: 600 }, 0.9);
    // The crop's corner, mapped through the photo's place, is the window's corner.
    expect(layout.photo.x + crop.x * layout.scale).toBeCloseTo(layout.window.x, 9);
    expect(layout.photo.y + crop.y * layout.scale).toBeCloseTo(layout.window.y, 9);
    expect(layout.photo.x + (crop.x + crop.width) * layout.scale).toBeCloseTo(layout.window.x + layout.window.width, 9);
    expect(layout.photo.width).toBeCloseTo(source.width * layout.scale, 9);
    expect(layout.photo.height).toBeCloseTo(source.height * layout.scale, 9);
  });

  it('zooming in (a smaller crop) makes the photo larger under the same window size', () => {
    const wide = cropViewLayout(source, { x: 0, y: 0, width: 4000, height: 3000 }, { width: 800, height: 600 });
    const tight = cropViewLayout(source, { x: 1000, y: 750, width: 2000, height: 1500 }, { width: 800, height: 600 });
    expect(tight.window.width).toBeCloseTo(wide.window.width, 9);
    expect(tight.scale).toBeCloseTo(wide.scale * 2, 9);
  });

  it('survives an empty viewport and a bad margin', () => {
    const layout = cropViewLayout(source, { x: 0, y: 0, width: 4000, height: 3000 }, { width: 0, height: 0 }, Number.NaN);
    expect(Number.isFinite(layout.scale)).toBe(true);
    expect(layout.scale).toBeGreaterThan(0);
    expect(Number.isFinite(layout.photo.x)).toBe(true);
  });
});
