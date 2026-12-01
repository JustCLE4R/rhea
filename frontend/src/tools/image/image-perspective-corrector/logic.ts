/**
 * Pure perspective-correction math (no DOM): 3×3 homography from 4 point pairs, inversion,
 * corner ordering, output sizing and an inverse-mapped warp with bilinear/nearest sampling.
 */

export interface Point {
  x: number;
  y: number;
}

/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];
/** Row-major 3×3 matrix. */
export type Matrix3 = [number, number, number, number, number, number, number, number, number];

export type Sampling = 'bilinear' | 'nearest';

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export const MAX_OUTPUT_SIDE = 6000;
export const MAX_OUTPUT_PIXELS = 24_000_000;

/** Solves A·x = b with Gaussian elimination and partial pivoting; null if singular. */
export function solveLinear(matrix: readonly (readonly number[])[], vector: readonly number[]): number[] | null {
  const n = vector.length;
  const a = matrix.map((row, i) => [...row, vector[i] ?? 0]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) if (Math.abs(a[row]?.[col] ?? 0) > Math.abs(a[pivot]?.[col] ?? 0)) pivot = row;
    const pivotRow = a[pivot];
    if (!pivotRow || Math.abs(pivotRow[col] ?? 0) < 1e-12) return null;
    [a[col], a[pivot]] = [pivotRow, a[col] ?? pivotRow];
    const current = a[col];
    if (!current) return null;
    for (let row = col + 1; row < n; row += 1) {
      const target = a[row];
      if (!target) continue;
      const factor = (target[col] ?? 0) / (current[col] ?? 1);
      for (let k = col; k <= n; k += 1) target[k] = (target[k] ?? 0) - factor * (current[k] ?? 0);
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    const r = a[row];
    if (!r) return null;
    let sum = r[n] ?? 0;
    for (let k = row + 1; k < n; k += 1) sum -= (r[k] ?? 0) * (x[k] ?? 0);
    x[row] = sum / (r[row] ?? 1);
  }
  return x.every(Number.isFinite) ? x : null;
}

/** Homography H (h33 = 1) such that H·src ≅ dst for the four point pairs; null if degenerate. */
export function computeHomography(src: Quad, dst: Quad): Matrix3 | null {
  const rows: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = src[i] as Point;
    const { x: u, y: v } = dst[i] as Point;
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear(rows, b);
  if (!h) return null;
  return [h[0] ?? 0, h[1] ?? 0, h[2] ?? 0, h[3] ?? 0, h[4] ?? 0, h[5] ?? 0, h[6] ?? 0, h[7] ?? 0, 1];
}

export function invert3(m: Matrix3): Matrix3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  return [A * inv, -(b * i - c * h) * inv, (b * f - c * e) * inv, B * inv, (a * i - c * g) * inv, -(a * f - c * d) * inv, C * inv, -(a * h - b * g) * inv, (a * e - b * d) * inv];
}

export function applyHomography(m: Matrix3, p: Point): Point | null {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  if (Math.abs(w) < 1e-12) return null;
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w };
}

/** Orders 4 arbitrary points as TL, TR, BR, BL (by coordinate sums/differences). */
export function orderCorners(points: readonly Point[]): Quad | null {
  if (points.length !== 4) return null;
  const bySum = [...points].sort((p, q) => p.x + p.y - (q.x + q.y));
  const byDiff = [...points].sort((p, q) => p.y - p.x - (q.y - q.x));
  const tl = bySum[0];
  const br = bySum[3];
  const tr = byDiff[0];
  const bl = byDiff[3];
  if (!tl || !br || !tr || !bl || new Set([tl, tr, br, bl]).size !== 4) return null;
  return [tl, tr, br, bl];
}

/** True if the quad (in order) is strictly convex and non-self-intersecting. */
export function isConvexQuad(quad: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = quad[i] as Point;
    const b = quad[(i + 1) % 4] as Point;
    const c = quad[(i + 2) % 4] as Point;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

export function defaultQuad(width: number, height: number, inset = 0.1): Quad {
  const dx = width * inset;
  const dy = height * inset;
  return [
    { x: dx, y: dy },
    { x: width - dx, y: dy },
    { x: width - dx, y: height - dy },
    { x: dx, y: height - dy },
  ];
}

const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

export const ASPECT_PRESETS = [
  { value: 'auto', label: 'Auto (from corners)', ratio: null },
  { value: 'a4-portrait', label: 'A4 / A-series portrait', ratio: 210 / 297 },
  { value: 'a4-landscape', label: 'A4 / A-series landscape', ratio: 297 / 210 },
  { value: 'letter-portrait', label: 'US Letter portrait', ratio: 8.5 / 11 },
  { value: 'letter-landscape', label: 'US Letter landscape', ratio: 11 / 8.5 },
  { value: 'card', label: 'ID / credit card', ratio: 85.6 / 53.98 },
  { value: 'square', label: 'Square', ratio: 1 },
  { value: '16:9', label: '16:9', ratio: 16 / 9 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
] as const;
export type AspectPreset = (typeof ASPECT_PRESETS)[number]['value'];

/** Output size: average opposite edges (auto) or a fixed aspect, capped to safe limits. */
export function outputSize(quad: Quad, aspect: AspectPreset = 'auto'): { width: number; height: number } {
  const [tl, tr, br, bl] = quad;
  let width = Math.max(distance(tl, tr), distance(bl, br));
  let height = Math.max(distance(tl, bl), distance(tr, br));
  const ratio = ASPECT_PRESETS.find((p) => p.value === aspect)?.ratio ?? null;
  if (ratio !== null) {
    const longest = Math.max(width, height);
    if (ratio >= 1) {
      width = longest;
      height = longest / ratio;
    } else {
      height = longest;
      width = longest * ratio;
    }
  }
  let scale = Math.min(1, MAX_OUTPUT_SIDE / Math.max(width, height, 1));
  if (width * height * scale * scale > MAX_OUTPUT_PIXELS) scale = Math.sqrt(MAX_OUTPUT_PIXELS / (width * height));
  let w = Math.max(1, Math.round(width * scale));
  let h = Math.max(1, Math.round(height * scale));
  // Rounding up both sides can overshoot the pixel cap by a hair; floor in that case.
  if (w * h > MAX_OUTPUT_PIXELS || Math.max(w, h) > MAX_OUTPUT_SIDE) {
    w = Math.max(1, Math.floor(width * scale));
    h = Math.max(1, Math.floor(height * scale));
  }
  return { width: w, height: h };
}

/**
 * Warps the quad region of `src` into a `width × height` rectangle. Each output pixel center is
 * mapped back into the source (inverse mapping, so there are no holes). Outside → transparent.
 */
export function warpPerspective(src: RgbaImage, quad: Quad, width: number, height: number, sampling: Sampling = 'bilinear'): Uint8ClampedArray<ArrayBuffer> | null {
  const rect: Quad = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  const map = computeHomography(rect, quad); // output → source
  if (!map) return null;
  const out = new Uint8ClampedArray(width * height * 4);
  const { data, width: sw, height: sh } = src;
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = map;
  for (let y = 0; y < height; y += 1) {
    const cy = y + 0.5;
    for (let x = 0; x < width; x += 1) {
      const cx = x + 0.5;
      const w = m6 * cx + m7 * cy + m8;
      const sx = (m0 * cx + m1 * cy + m2) / w - 0.5;
      const sy = (m3 * cx + m4 * cy + m5) / w - 0.5;
      const o = (y * width + x) * 4;
      if (sampling === 'nearest') {
        const ix = Math.round(sx);
        const iy = Math.round(sy);
        if (ix < 0 || iy < 0 || ix >= sw || iy >= sh) continue;
        const i = (iy * sw + ix) * 4;
        out[o] = data[i] ?? 0;
        out[o + 1] = data[i + 1] ?? 0;
        out[o + 2] = data[i + 2] ?? 0;
        out[o + 3] = data[i + 3] ?? 0;
        continue;
      }
      if (sx < -0.5 || sy < -0.5 || sx > sw - 0.5 || sy > sh - 0.5) continue;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
      const y0 = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const y1 = Math.min(sh - 1, y0 + 1);
      const fx = Math.max(0, Math.min(1, sx - x0));
      const fy = Math.max(0, Math.min(1, sy - y0));
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      for (let c = 0; c < 4; c += 1) {
        const top = (data[i00 + c] ?? 0) * (1 - fx) + (data[i10 + c] ?? 0) * fx;
        const bottom = (data[i01 + c] ?? 0) * (1 - fx) + (data[i11 + c] ?? 0) * fx;
        out[o + c] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return out;
}

export function correctedFileName(name: string, format: 'png' | 'jpeg'): string {
  return `${name.replace(/\.[^.]+$/, '') || 'image'}-corrected.${format === 'png' ? 'png' : 'jpg'}`;
}
