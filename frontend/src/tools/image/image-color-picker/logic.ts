/**
 * Pure pixel color formatter and Median-Cut dominant-palette quantizer.
 * No React, no DOM/Canvas APIs, never throws on user input.
 */

export interface SampledColor {
  r: number;
  g: number;
  b: number;
  a: number;
  hex: string;
  rgbCss: string;
  hslCss: string;
  isLight: boolean;
}

export interface DominantColorSwatch extends SampledColor {
  percentage: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function rgbToHslCss(r: number, g: number, b: number): string {
  const rn = clamp(r, 0, 255) / 255;
  const gn = clamp(g, 0, 255) / 255;
  const bn = clamp(b, 0, 255) / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h = Math.round(((h * 60) % 360 + 360) % 360);
  }

  return `hsl(${h}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

export function isLightRgb(r: number, g: number, b: number): boolean {
  const channel = (v: number) => {
    const s = clamp(v, 0, 255) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b) > 0.179;
}

export function formatSampledPixel(r: number, g: number, b: number, a = 255): SampledColor {
  const cr = clamp(Math.round(r), 0, 255);
  const cg = clamp(Math.round(g), 0, 255);
  const cb = clamp(Math.round(b), 0, 255);
  const ca = clamp(Math.round(a), 0, 255);
  return {
    r: cr,
    g: cg,
    b: cb,
    a: ca,
    hex: rgbToHex(cr, cg, cb),
    rgbCss: `rgb(${cr}, ${cg}, ${cb})`,
    hslCss: rgbToHslCss(cr, cg, cb),
    isLight: isLightRgb(cr, cg, cb),
  };
}

interface RgbPixel {
  r: number;
  g: number;
  b: number;
}

interface ColorBox {
  pixels: RgbPixel[];
  rMin: number;
  rMax: number;
  gMin: number;
  gMax: number;
  bMin: number;
  bMax: number;
}

function buildBox(pixels: RgbPixel[]): ColorBox {
  let rMin = 255;
  let rMax = 0;
  let gMin = 255;
  let gMax = 0;
  let bMin = 255;
  let bMax = 0;

  for (const p of pixels) {
    if (p.r < rMin) rMin = p.r;
    if (p.r > rMax) rMax = p.r;
    if (p.g < gMin) gMin = p.g;
    if (p.g > gMax) gMax = p.g;
    if (p.b < bMin) bMin = p.b;
    if (p.b > bMax) bMax = p.b;
  }

  return { pixels, rMin, rMax, gMin, gMax, bMin, bMax };
}

function boxRangeScore(box: ColorBox): number {
  const maxSpan = Math.max(box.rMax - box.rMin, box.gMax - box.gMin, box.bMax - box.bMin);
  if (maxSpan === 0 || box.pixels.length < 2) return 0;
  return maxSpan * Math.log2(box.pixels.length + 1);
}

/**
 * Extracts up to `maxColors` (default 8) dominant colors from raw RGBA pixel bytes
 * using Median-Cut quantization. Subsamples large images so even 4K photos run in < 10 ms.
 */
export function extractDominantPalette(
  rgba: Uint8Array,
  maxColors = 8,
): DominantColorSwatch[] {
  const totalPixels = Math.floor(rgba.length / 4);
  if (totalPixels === 0 || maxColors < 1) return [];

  const targetSamples = 12_000;
  const stride = Math.max(1, Math.floor(totalPixels / targetSamples));
  const samples: RgbPixel[] = [];

  for (let p = 0; p < totalPixels; p += stride) {
    const offset = p * 4;
    const a = rgba[offset + 3] ?? 255;
    if (a < 128) continue; // Ignore mostly-transparent background pixels
    samples.push({
      r: rgba[offset] ?? 0,
      g: rgba[offset + 1] ?? 0,
      b: rgba[offset + 2] ?? 0,
    });
  }

  if (samples.length === 0) return [];

  const boxes: ColorBox[] = [buildBox(samples)];

  while (boxes.length < maxColors) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (!box) continue;
      const score = boxRangeScore(box);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;
    const target = boxes[bestIdx];
    if (!target) break;

    const rSpan = target.rMax - target.rMin;
    const gSpan = target.gMax - target.gMin;
    const bSpan = target.bMax - target.bMin;

    const channel: 'r' | 'g' | 'b' =
      rSpan >= gSpan && rSpan >= bSpan ? 'r' : gSpan >= bSpan ? 'g' : 'b';

    const sorted = [...target.pixels].sort((a, b) => a[channel] - b[channel]);
    let splitIdx = Math.floor(sorted.length / 2);
    const firstVal = sorted[0]?.[channel] ?? 0;
    const lastVal = sorted[sorted.length - 1]?.[channel] ?? 0;
    const midVal = sorted[splitIdx]?.[channel] ?? 0;

    // Avoid slicing through a solid run of identical channel values (e.g. flat backgrounds/logos)
    if (midVal === lastVal) {
      while (splitIdx > 1 && (sorted[splitIdx - 1]?.[channel] ?? 0) === lastVal) {
        splitIdx -= 1;
      }
    } else if (midVal === firstVal) {
      while (splitIdx < sorted.length - 1 && (sorted[splitIdx]?.[channel] ?? 0) === firstVal) {
        splitIdx += 1;
      }
    }

    const left = sorted.slice(0, splitIdx);
    const right = sorted.slice(splitIdx);
    if (left.length === 0 || right.length === 0) break;

    boxes.splice(bestIdx, 1, buildBox(left), buildBox(right));
  }

  const rawSwatches = boxes
    .map((box) => {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (const px of box.pixels) {
        rSum += px.r;
        gSum += px.g;
        bSum += px.b;
      }
      const count = box.pixels.length;
      const base = formatSampledPixel(rSum / count, gSum / count, bSum / count, 255);
      return {
        ...base,
        count,
      };
    })
    .sort((a, b) => b.count - a.count);

  // Merge buckets that round to the exact same hex
  const merged = new Map<string, { base: SampledColor; count: number }>();
  for (const item of rawSwatches) {
    const existing = merged.get(item.hex);
    if (existing) {
      existing.count += item.count;
    } else {
      merged.set(item.hex, { base: item, count: item.count });
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, maxColors)
    .map(({ base, count }) => ({
      ...base,
      percentage: Number(((count / samples.length) * 100).toFixed(1)),
    }));
}
