/**
 * Pure dimension capping, MIME resolution, savings math, and batch aggregation
 * for Image Compressor. No React, no DOM/Canvas APIs, never throws on user input.
 */

export type CompressOutputSetting = 'original' | 'image/webp' | 'image/jpeg' | 'image/png';
export type CompressMime = 'image/webp' | 'image/jpeg' | 'image/png';

export interface CompressOptions {
  quality: number;
  maxDimension: number;
  outputFormat: CompressOutputSetting;
}

export const DEFAULT_COMPRESS_OPTIONS: CompressOptions = {
  quality: 78,
  maxDimension: 0,
  outputFormat: 'image/webp',
};

export function resolveCompressionMime(
  inputMime: string,
  setting: CompressOutputSetting,
): CompressMime {
  if (setting !== 'original') return setting;
  const normalized = inputMime.trim().toLowerCase();
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'image/jpeg';
  if (normalized === 'image/png') return 'image/png';
  return 'image/webp';
}

/** Scales down proportionally if `max(width, height) > maxDimension`; never upscales. */
export function computeCappedDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
    return { width, height };
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width, height };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface CompressionStats {
  savedBytes: number;
  savedPercent: number;
  isSmaller: boolean;
}

export function calculateCompressionStats(
  originalBytes: number,
  compressedBytes: number,
): CompressionStats {
  if (originalBytes <= 0 || compressedBytes < 0) {
    return { savedBytes: 0, savedPercent: 0, isSmaller: false };
  }
  const savedBytes = originalBytes - compressedBytes;
  const savedPercent = Number(((savedBytes / originalBytes) * 100).toFixed(1));
  return {
    savedBytes,
    savedPercent,
    isSmaller: compressedBytes < originalBytes,
  };
}

export function aggregateBatchCompression(
  items: readonly { originalBytes: number; compressedBytes: number }[],
): { totalOriginal: number; totalCompressed: number; savedPercent: number } {
  let totalOriginal = 0;
  let totalCompressed = 0;
  for (const item of items) {
    totalOriginal += Math.max(0, item.originalBytes);
    totalCompressed += Math.max(0, item.compressedBytes);
  }
  const stats = calculateCompressionStats(totalOriginal, totalCompressed);
  return {
    totalOriginal,
    totalCompressed,
    savedPercent: stats.savedPercent,
  };
}

export function buildCompressedFilename(originalName: string, mime: CompressMime): string {
  const base = originalName.trim().replace(/\.[^.]+$/, '') || 'image';
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp';
  return `${base}-compressed.${ext}`;
}
