/**
 * Pure geometry for Image Cropper & Rotator: 90° orientation swaps, aspect-ratio box fitting,
 * percentage-to-pixel clamping, and export filenames. No React, no DOM/Canvas APIs.
 */

export type AspectPreset = 'free' | '1:1' | '16:9' | '4:3' | '9:16';
export type RotationDegrees = 0 | 90 | 180 | 270;
export type CropOutputMime = 'image/png' | 'image/jpeg' | 'image/webp';

export interface CropBoxPercent {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export const DEFAULT_CROP_BOX: CropBoxPercent = {
  x: 10,
  y: 10,
  width: 80,
  height: 80,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function rotate90Clockwise(current: RotationDegrees): RotationDegrees {
  const next = (current + 90) % 360;
  if (next === 90 || next === 180 || next === 270) return next;
  return 0;
}

export function rotate90CounterClockwise(current: RotationDegrees): RotationDegrees {
  const next = (current + 270) % 360;
  if (next === 90 || next === 180 || next === 270) return next;
  return 0;
}

export function getOrientedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotation: RotationDegrees,
): { width: number; height: number } {
  if (naturalWidth <= 0 || naturalHeight <= 0) return { width: 0, height: 0 };
  if (rotation === 90 || rotation === 270) {
    return { width: naturalHeight, height: naturalWidth };
  }
  return { width: naturalWidth, height: naturalHeight };
}

export function getAspectRatioNumber(preset: AspectPreset): number | null {
  switch (preset) {
    case 'free':
      return null;
    case '1:1':
      return 1;
    case '16:9':
      return 16 / 9;
    case '4:3':
      return 4 / 3;
    case '9:16':
      return 9 / 16;
  }
}

/** Computes a centered crop box (in 0–100% coordinates) matching `preset` inside `frameW × frameH`. */
export function fitCropBoxForAspect(
  frameWidth: number,
  frameHeight: number,
  preset: AspectPreset,
): CropBoxPercent {
  if (frameWidth <= 0 || frameHeight <= 0 || preset === 'free') {
    return { ...DEFAULT_CROP_BOX };
  }
  const ratio = getAspectRatioNumber(preset) ?? 1;
  const maxFraction = 0.85;
  let pixelW = frameWidth * maxFraction;
  let pixelH = pixelW / ratio;

  if (pixelH > frameHeight * maxFraction) {
    pixelH = frameHeight * maxFraction;
    pixelW = pixelH * ratio;
  }

  const width = Number(((pixelW / frameWidth) * 100).toFixed(2));
  const height = Number(((pixelH / frameHeight) * 100).toFixed(2));
  const x = Number(((100 - width) / 2).toFixed(2));
  const y = Number(((100 - height) / 2).toFixed(2));

  return { x, y, width, height };
}

/** Clamps a percentage crop box inside [0, 100], preserving aspect ratio when locked. */
export function clampCropBox(
  box: CropBoxPercent,
  frameWidth: number,
  frameHeight: number,
  preset: AspectPreset,
): CropBoxPercent {
  const minPercent = 5;
  if (frameWidth <= 0 || frameHeight <= 0) {
    return { ...DEFAULT_CROP_BOX };
  }

  const ratio = getAspectRatioNumber(preset);
  if (ratio === null) {
    const width = clamp(box.width, minPercent, 100);
    const height = clamp(box.height, minPercent, 100);
    const x = clamp(box.x, 0, 100 - width);
    const y = clamp(box.y, 0, 100 - height);
    return {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      width: Number(width.toFixed(2)),
      height: Number(height.toFixed(2)),
    };
  }

  // Convert desired width% to pixels, compute height from ratio, and cap to frame bounds
  let pixelW = (clamp(box.width, minPercent, 100) / 100) * frameWidth;
  let pixelH = pixelW / ratio;
  if (pixelH > frameHeight) {
    pixelH = frameHeight;
    pixelW = pixelH * ratio;
  }
  const minPx = Math.min(frameWidth, frameHeight) * (minPercent / 100);
  if (pixelW < minPx) {
    pixelW = minPx;
    pixelH = pixelW / ratio;
  }
  if (pixelH < minPx) {
    pixelH = minPx;
    pixelW = pixelH * ratio;
  }

  const width = clamp((pixelW / frameWidth) * 100, 1, 100);
  const height = clamp((pixelH / frameHeight) * 100, 1, 100);
  const x = clamp(box.x, 0, 100 - width);
  const y = clamp(box.y, 0, 100 - height);

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    height: Number(height.toFixed(2)),
  };
}

/** Converts a percentage crop box into safe integer pixel coordinates inside `orientedW × orientedH`. */
export function cropBoxToPixels(
  box: CropBoxPercent,
  orientedWidth: number,
  orientedHeight: number,
): PixelCropRect {
  if (orientedWidth <= 0 || orientedHeight <= 0) {
    return { sx: 0, sy: 0, sw: 0, sh: 0 };
  }
  const sx = clamp(Math.round((box.x / 100) * orientedWidth), 0, orientedWidth - 1);
  const sy = clamp(Math.round((box.y / 100) * orientedHeight), 0, orientedHeight - 1);
  const sw = clamp(Math.round((box.width / 100) * orientedWidth), 1, orientedWidth - sx);
  const sh = clamp(Math.round((box.height / 100) * orientedHeight), 1, orientedHeight - sy);
  return { sx, sy, sw, sh };
}

export function buildCroppedFilename(
  originalFilename: string,
  width: number,
  height: number,
  mime: CropOutputMime,
): string {
  const base = originalFilename.trim().replace(/\.[^.]+$/, '') || 'image';
  const ext = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'webp';
  return `${base}-crop-${width}x${height}.${ext}`;
}
