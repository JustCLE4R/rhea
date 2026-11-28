/**
 * Pure dimension, aspect-ratio, file-naming, and size-delta calculations for Image Resizer.
 * No React, no DOM/Canvas APIs, never throws on user input.
 */

export type ResizeMode = 'dimensions' | 'percentage';
export type OutputImageMime = 'image/png' | 'image/jpeg' | 'image/webp';
export type ResampleQuality = 'low' | 'medium' | 'high';

export const MIN_DIMENSION = 1;
export const MAX_DIMENSION = 8192;
export const MIN_PERCENTAGE = 1;
export const MAX_PERCENTAGE = 400;

export interface ResizeOptions {
  mode: ResizeMode;
  width: number;
  height: number;
  percentage: number;
  lockAspectRatio: boolean;
  format: OutputImageMime;
  quality: number;
  smoothing: ResampleQuality;
  jpegBackground: string;
}

export const DEFAULT_RESIZE_OPTIONS: ResizeOptions = {
  mode: 'dimensions',
  width: 1280,
  height: 720,
  percentage: 50,
  lockAspectRatio: true,
  format: 'image/webp',
  quality: 85,
  smoothing: 'high',
  jpegBackground: '#ffffff',
};

export interface TargetDimensionsResult {
  width: number;
  height: number;
  error: string | null;
}

export function computeProportionalHeight(
  originalWidth: number,
  originalHeight: number,
  targetWidth: number,
): number {
  if (originalWidth <= 0 || originalHeight <= 0 || targetWidth <= 0) return 1;
  return Math.max(1, Math.round((targetWidth * originalHeight) / originalWidth));
}

export function computeProportionalWidth(
  originalWidth: number,
  originalHeight: number,
  targetHeight: number,
): number {
  if (originalWidth <= 0 || originalHeight <= 0 || targetHeight <= 0) return 1;
  return Math.max(1, Math.round((targetHeight * originalWidth) / originalHeight));
}

/** Validates and computes output pixel dimensions from either pixel inputs or scale percentage. */
export function resolveTargetDimensions(
  originalWidth: number,
  originalHeight: number,
  options: Pick<ResizeOptions, 'mode' | 'width' | 'height' | 'percentage'>,
): TargetDimensionsResult {
  if (!Number.isFinite(originalWidth) || !Number.isFinite(originalHeight) || originalWidth <= 0 || originalHeight <= 0) {
    return { width: 0, height: 0, error: 'Source image dimensions must be positive numbers.' };
  }

  if (options.mode === 'percentage') {
    if (
      !Number.isFinite(options.percentage) ||
      options.percentage < MIN_PERCENTAGE ||
      options.percentage > MAX_PERCENTAGE
    ) {
      return {
        width: 0,
        height: 0,
        error: `Scale percentage must be between ${MIN_PERCENTAGE}% and ${MAX_PERCENTAGE}%.`,
      };
    }
    const factor = options.percentage / 100;
    const width = Math.max(1, Math.round(originalWidth * factor));
    const height = Math.max(1, Math.round(originalHeight * factor));
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      return {
        width: 0,
        height: 0,
        error: `Scaled size (${width}×${height}) exceeds the maximum ${MAX_DIMENSION}×${MAX_DIMENSION} px canvas limit.`,
      };
    }
    return { width, height, error: null };
  }

  const w = Math.round(options.width);
  const h = Math.round(options.height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < MIN_DIMENSION || h < MIN_DIMENSION) {
    return {
      width: 0,
      height: 0,
      error: `Width and height must be at least ${MIN_DIMENSION} px.`,
    };
  }
  if (w > MAX_DIMENSION || h > MAX_DIMENSION) {
    return {
      width: 0,
      height: 0,
      error: `Width and height cannot exceed ${MAX_DIMENSION} px.`,
    };
  }
  return { width: w, height: h, error: null };
}

export function getExtensionForMime(mime: OutputImageMime): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
  }
}

export function buildResizedFilename(
  originalFilename: string,
  width: number,
  height: number,
  mime: OutputImageMime,
): string {
  const base = originalFilename.trim().replace(/\.[^.]+$/, '') || 'image';
  const ext = getExtensionForMime(mime);
  return `${base}-${width}x${height}.${ext}`;
}

export interface ByteComparison {
  deltaBytes: number;
  percentChange: number;
  summaryLabel: string;
}

export function compareByteSizes(beforeBytes: number, afterBytes: number): ByteComparison {
  if (beforeBytes <= 0 || afterBytes < 0) {
    return { deltaBytes: 0, percentChange: 0, summaryLabel: '0%' };
  }
  const deltaBytes = afterBytes - beforeBytes;
  const percentChange = Number(((deltaBytes / beforeBytes) * 100).toFixed(1));
  if (percentChange < 0) {
    return { deltaBytes, percentChange, summaryLabel: `${percentChange}% smaller` };
  }
  if (percentChange > 0) {
    return { deltaBytes, percentChange, summaryLabel: `+${percentChange}% larger` };
  }
  return { deltaBytes: 0, percentChange: 0, summaryLabel: 'Same size' };
}
