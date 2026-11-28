/**
 * Pure placement geometry (corners, center, and rotated diagonal tiled grids)
 * and filename helpers for Image Watermark Tool. No React, no DOM/Canvas APIs.
 */

export type WatermarkMode = 'text' | 'logo';
export type WatermarkPosition =
  | 'bottom-right'
  | 'bottom-left'
  | 'top-right'
  | 'top-left'
  | 'center'
  | 'tiled';
export type WatermarkExportMime = 'image/png' | 'image/jpeg' | 'image/webp';

export interface WatermarkOptions {
  mode: WatermarkMode;
  text: string;
  position: WatermarkPosition;
  opacity: number;
  sizePercent: number;
  rotationDeg: number;
  color: string;
  dropShadow: boolean;
  marginPercent: number;
  tileSpacing: number;
  outputMime: WatermarkExportMime;
  quality: number;
}

export const DEFAULT_WATERMARK_OPTIONS: WatermarkOptions = {
  mode: 'text',
  text: '© Confidential',
  position: 'bottom-right',
  opacity: 55,
  sizePercent: 6,
  rotationDeg: 0,
  color: '#ffffff',
  dropShadow: true,
  marginPercent: 4,
  tileSpacing: 2.6,
  outputMime: 'image/png',
  quality: 92,
};

export interface CenterPoint {
  centerX: number;
  centerY: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/** Computes the center coordinate `(centerX, centerY)` of a single watermark element. */
export function computeSingleWatermarkCenter(
  canvasWidth: number,
  canvasHeight: number,
  itemWidth: number,
  itemHeight: number,
  position: Exclude<WatermarkPosition, 'tiled'>,
  marginPercent: number,
): CenterPoint {
  if (canvasWidth <= 0 || canvasHeight <= 0) return { centerX: 0, centerY: 0 };
  const margin = (clamp(marginPercent, 0, 25) / 100) * Math.min(canvasWidth, canvasHeight);
  const halfW = itemWidth / 2;
  const halfH = itemHeight / 2;

  switch (position) {
    case 'top-left':
      return { centerX: margin + halfW, centerY: margin + halfH };
    case 'top-right':
      return { centerX: canvasWidth - margin - halfW, centerY: margin + halfH };
    case 'bottom-left':
      return { centerX: margin + halfW, centerY: canvasHeight - margin - halfH };
    case 'bottom-right':
      return { centerX: canvasWidth - margin - halfW, centerY: canvasHeight - margin - halfH };
    case 'center':
      return { centerX: canvasWidth / 2, centerY: canvasHeight / 2 };
  }
}

/**
 * Generates center points covering the entire canvas (including corners when rotated)
 * in a staggered diagonal grid, capped to prevent excessive draw calls on huge canvases.
 */
export function computeTiledWatermarkCenters(
  canvasWidth: number,
  canvasHeight: number,
  itemWidth: number,
  itemHeight: number,
  spacingMultiplier: number,
): CenterPoint[] {
  if (canvasWidth <= 0 || canvasHeight <= 0) return [];
  const mult = clamp(spacingMultiplier, 1.3, 6);
  const stepX = Math.max(48, itemWidth * mult);
  const stepY = Math.max(48, Math.max(itemHeight, itemWidth * 0.35) * mult);

  const points: CenterPoint[] = [];
  const padX = stepX;
  const padY = stepY;
  const maxPoints = 400;

  let rowIdx = 0;
  for (let y = -padY; y <= canvasHeight + padY && points.length < maxPoints; y += stepY) {
    const rowOffset = rowIdx % 2 === 1 ? stepX / 2 : 0;
    for (
      let x = -padX + rowOffset;
      x <= canvasWidth + padX && points.length < maxPoints;
      x += stepX
    ) {
      points.push({
        centerX: Number(x.toFixed(1)),
        centerY: Number(y.toFixed(1)),
      });
    }
    rowIdx += 1;
  }

  return points;
}

export function buildWatermarkedFilename(
  originalName: string,
  mime: WatermarkExportMime,
): string {
  const base = originalName.trim().replace(/\.[^.]+$/, '') || 'image';
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
  return `${base}-watermarked.${ext}`;
}
