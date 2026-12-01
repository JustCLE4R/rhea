import { describe, expect, it } from 'vitest';
import {
  applyHomography,
  computeHomography,
  correctedFileName,
  defaultQuad,
  invert3,
  isConvexQuad,
  type Matrix3,
  orderCorners,
  outputSize,
  type Quad,
  type RgbaImage,
  solveLinear,
  warpPerspective,
} from './logic';

const square: Quad = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];
const skewed: Quad = [
  { x: 2, y: 1 },
  { x: 12, y: 3 },
  { x: 11, y: 14 },
  { x: 0, y: 9 },
];

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

/** 4×4 image whose pixel (x, y) has R = x·60, G = y·60. */
function gradient(): RgbaImage {
  const width = 4;
  const height = 4;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = x * 60;
      data[i + 1] = y * 60;
      data[i + 3] = 255;
    }
  return { width, height, data };
}

describe('linear algebra', () => {
  it('solves linear systems and detects singular ones', () => {
    expect(solveLinear([[2, 1], [1, 3]], [3, 5])?.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.8, 1.4]);
    expect(solveLinear([[1, 2], [2, 4]], [1, 2])).toBeNull();
  });

  it('computes a homography mapping each corner exactly', () => {
    const h = computeHomography(square, skewed);
    if (!h) throw new Error('no homography');
    skewed.forEach((target, i) => {
      const mapped = applyHomography(h, square[i] as { x: number; y: number });
      close(mapped?.x ?? NaN, target.x);
      close(mapped?.y ?? NaN, target.y);
    });
  });

  it('gives the identity for identical quads', () => {
    const h = computeHomography(square, square);
    expect(h?.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('inverts homographies (round trip)', () => {
    const h = computeHomography(square, skewed);
    const inv = h ? invert3(h) : null;
    if (!h || !inv) throw new Error('not invertible');
    const p = { x: 3.3, y: 7.1 };
    const back = applyHomography(inv, applyHomography(h, p) ?? p);
    close(back?.x ?? NaN, p.x);
    close(back?.y ?? NaN, p.y);
    expect(invert3([1, 2, 3, 2, 4, 6, 0, 0, 1] as Matrix3)).toBeNull();
  });

  it('rejects degenerate (collinear) quads', () => {
    const line: Quad = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ];
    expect(computeHomography(square, line)).toBeNull();
  });
});

describe('corner helpers', () => {
  it('orders shuffled corners as TL, TR, BR, BL', () => {
    const shuffled = [skewed[2], skewed[0], skewed[3], skewed[1]].filter((p): p is { x: number; y: number } => p !== undefined);
    expect(orderCorners(shuffled)).toEqual(skewed);
    expect(orderCorners([{ x: 0, y: 0 }])).toBeNull();
  });

  it('checks convexity', () => {
    expect(isConvexQuad(square)).toBe(true);
    expect(isConvexQuad(skewed)).toBe(true);
    const bowtie: Quad = [square[0], square[2], square[1], square[3]];
    expect(isConvexQuad(bowtie)).toBe(false);
  });

  it('builds a default inset quad', () => {
    expect(defaultQuad(100, 50)).toEqual([
      { x: 10, y: 5 },
      { x: 90, y: 5 },
      { x: 90, y: 45 },
      { x: 10, y: 45 },
    ]);
  });
});

describe('outputSize', () => {
  it('uses the longest opposite edges in auto mode', () => {
    expect(outputSize(square)).toEqual({ width: 10, height: 10 });
    expect(outputSize(skewed).width).toBeGreaterThan(10);
  });

  it('applies aspect presets', () => {
    const a4 = outputSize([{ x: 0, y: 0 }, { x: 2100, y: 0 }, { x: 2100, y: 2970 }, { x: 0, y: 2970 }], 'a4-portrait');
    expect(a4).toEqual({ width: 2100, height: 2970 });
    expect(outputSize(square, '16:9')).toEqual({ width: 10, height: 6 });
  });

  it('caps huge outputs', () => {
    const huge: Quad = [{ x: 0, y: 0 }, { x: 50000, y: 0 }, { x: 50000, y: 50000 }, { x: 0, y: 50000 }];
    const size = outputSize(huge);
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(6000);
    expect(size.width * size.height).toBeLessThanOrEqual(24_000_000);
  });
});

describe('warpPerspective', () => {
  it('reproduces the image for the full-frame quad (nearest)', () => {
    const src = gradient();
    const full: Quad = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(Array.from(warpPerspective(src, full, 4, 4, 'nearest') ?? [])).toEqual(Array.from(src.data));
  });

  it('reproduces the image for the full-frame quad (bilinear)', () => {
    const src = gradient();
    const full: Quad = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    const out = warpPerspective(src, full, 4, 4, 'bilinear');
    expect(Array.from(out ?? []).every((v, i) => Math.abs(v - (src.data[i] ?? 0)) <= 1)).toBe(true);
  });

  it('crops and flips via corner order (top-right region, mirrored)', () => {
    const src = gradient();
    // Right half of the image, with corners given right-to-left → horizontal mirror.
    const mirroredRightHalf: Quad = [{ x: 4, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 4 }, { x: 4, y: 4 }];
    const out = warpPerspective(src, mirroredRightHalf, 2, 4, 'nearest');
    if (!out) throw new Error('warp failed');
    expect([out[0], out[4]]).toEqual([180, 120]); // first row: x=3 then x=2
  });

  it('leaves pixels outside the source transparent', () => {
    const src = gradient();
    const beyond: Quad = [{ x: -4, y: -4 }, { x: 8, y: -4 }, { x: 8, y: 8 }, { x: -4, y: 8 }];
    const out = warpPerspective(src, beyond, 12, 12, 'nearest');
    expect(out?.[3]).toBe(0);
  });

  it('returns null for degenerate quads', () => {
    expect(warpPerspective(gradient(), [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }], 4, 4)).toBeNull();
  });

  it('names the output file', () => {
    expect(correctedFileName('scan.HEIC', 'jpeg')).toBe('scan-corrected.jpg');
    expect(correctedFileName('doc.png', 'png')).toBe('doc-corrected.png');
  });
});
