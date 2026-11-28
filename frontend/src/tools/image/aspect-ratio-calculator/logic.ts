/**
 * Pure GCD aspect-ratio reduction, proportional dimension solver, and resolution presets.
 * No React, no DOM APIs, never throws on user input.
 */

export interface ResolutionPreset {
  label: string;
  width: number;
  height: number;
  tag: string;
}

export const RESOLUTION_PRESETS: readonly ResolutionPreset[] = [
  { label: 'HD 720p', width: 1280, height: 720, tag: '16:9' },
  { label: 'Full HD 1080p', width: 1920, height: 1080, tag: '16:9' },
  { label: 'QHD 1440p', width: 2560, height: 1440, tag: '16:9' },
  { label: '4K UHD', width: 3840, height: 2160, tag: '16:9' },
  { label: 'Ultrawide QHD', width: 3440, height: 1440, tag: '43:18' },
  { label: 'Classic 4:3', width: 1600, height: 1200, tag: '4:3' },
  { label: 'Square 1:1', width: 1080, height: 1080, tag: 'Instagram' },
  { label: 'Portrait 4:5', width: 1080, height: 1350, tag: 'Feed' },
  { label: 'Vertical 9:16', width: 1080, height: 1920, tag: 'Shorts / Reels' },
  { label: 'Open Graph', width: 1200, height: 630, tag: 'Social' },
];

export interface AspectRatioAnalysis {
  ratioW: number;
  ratioH: number;
  ratioLabel: string;
  decimalRatio: number;
  orientation: 'landscape' | 'portrait' | 'square';
  megapixels: number;
  cssRule: string;
  paddingBottomPercent: string;
  error: string | null;
}

/** Greatest common divisor via iterative Euclidean algorithm. */
export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  if (x === 0) return y || 1;
  if (y === 0) return x || 1;
  while (y !== 0) {
    const rem = x % y;
    x = y;
    y = rem;
  }
  return x || 1;
}

export function analyzeAspectRatio(width: number, height: number): AspectRatioAnalysis {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return {
      ratioW: 0,
      ratioH: 0,
      ratioLabel: '—',
      decimalRatio: 0,
      orientation: 'square',
      megapixels: 0,
      cssRule: '',
      paddingBottomPercent: '',
      error: 'Enter positive numbers for both width and height.',
    };
  }

  const intW = Math.round(width);
  const intH = Math.round(height);
  if (intW <= 0 || intH <= 0) {
    return {
      ratioW: 0,
      ratioH: 0,
      ratioLabel: '—',
      decimalRatio: 0,
      orientation: 'square',
      megapixels: 0,
      cssRule: '',
      paddingBottomPercent: '',
      error: 'Width and height must round to at least 1 px.',
    };
  }

  const divisor = gcd(intW, intH);
  const ratioW = intW / divisor;
  const ratioH = intH / divisor;
  const decimalRatio = Number((width / height).toFixed(4));
  const orientation =
    intW > intH ? 'landscape' : intH > intW ? 'portrait' : 'square';
  const megapixels = Number(((width * height) / 1_000_000).toFixed(2));
  const paddingPct = Number(((height / width) * 100).toFixed(4));

  return {
    ratioW,
    ratioH,
    ratioLabel: `${ratioW}:${ratioH}`,
    decimalRatio,
    orientation,
    megapixels,
    cssRule: `aspect-ratio: ${ratioW} / ${ratioH};`,
    paddingBottomPercent: `${paddingPct}%`,
    error: null,
  };
}

export function solveProportionalHeight(
  ratioW: number,
  ratioH: number,
  targetWidth: number,
): number | null {
  if (
    !Number.isFinite(ratioW) ||
    !Number.isFinite(ratioH) ||
    !Number.isFinite(targetWidth) ||
    ratioW <= 0 ||
    ratioH <= 0 ||
    targetWidth <= 0
  ) {
    return null;
  }
  return Math.max(1, Math.round((targetWidth * ratioH) / ratioW));
}

export function solveProportionalWidth(
  ratioW: number,
  ratioH: number,
  targetHeight: number,
): number | null {
  if (
    !Number.isFinite(ratioW) ||
    !Number.isFinite(ratioH) ||
    !Number.isFinite(targetHeight) ||
    ratioW <= 0 ||
    ratioH <= 0 ||
    targetHeight <= 0
  ) {
    return null;
  }
  return Math.max(1, Math.round((targetHeight * ratioW) / ratioH));
}
