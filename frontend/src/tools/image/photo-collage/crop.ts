// Photo Collage: crop maths. A crop is the part of a photo that shows, as a rectangle in the photo's own
// pixels. Panning, zooming, aspect presets and trimming a side all change that rectangle and nothing
// else; logic.ts keeps the layer's frame in step (D72, D73). Pure: no DOM.
import { clampNumber } from '@/lib/editor-maths';
import type { Point } from './geometry';

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest crop side, in the photo's pixels. */
export const MIN_CROP = 8;
/** How far the zoom slider goes, as a multiple of the largest crop with the same aspect ratio. */
export const MAX_ZOOM = 8;

export function fullRect(source: Size): Rect {
  return { x: 0, y: 0, width: source.width, height: source.height };
}

/**
 * Forces any value into a valid crop of `source`: sizes between `MIN_CROP` (or the whole side, if the
 * photo is smaller) and the photo's side, and a position that keeps the crop inside the photo.
 * Anything that is not a number falls back to the whole photo.
 */
export function clampRect(value: unknown, source: Size): Rect {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const width = clampNumber(raw.width, Math.min(MIN_CROP, source.width), source.width, source.width);
  const height = clampNumber(raw.height, Math.min(MIN_CROP, source.height), source.height, source.height);
  return {
    x: clampNumber(raw.x, 0, source.width - width, 0),
    y: clampNumber(raw.y, 0, source.height - height, 0),
    width,
    height,
  };
}

/** The largest rectangle of the given aspect ratio (width ÷ height) that fits inside the photo. */
export function coverSize(source: Size, aspect: number): Size {
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : source.width / source.height;
  if (source.width / source.height > ratio) return { width: source.height * ratio, height: source.height };
  return { width: source.width, height: source.width / ratio };
}

/** The largest crop of that aspect ratio, centred on `around` (the photo's centre by default) and kept inside the photo. */
export function coverRect(source: Size, aspect: number, around?: Point): Rect {
  const size = coverSize(source, aspect);
  const width = Math.min(source.width, Math.max(size.width, Math.min(MIN_CROP, source.width)));
  const height = Math.min(source.height, Math.max(size.height, Math.min(MIN_CROP, source.height)));
  const centreX = around && Number.isFinite(around.x) ? around.x : source.width / 2;
  const centreY = around && Number.isFinite(around.y) ? around.y : source.height / 2;
  return {
    x: clampNumber(centreX - width / 2, 0, source.width - width, 0),
    y: clampNumber(centreY - height / 2, 0, source.height - height, 0),
    width,
    height,
  };
}

export function rectCentre(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** Moves the crop by (dx, dy) photo pixels; it stops at the photo's edges, so no corner is ever empty. */
export function panRect(rect: Rect, source: Size, dx: number, dy: number): Rect {
  const moveX = Number.isFinite(dx) ? dx : 0;
  const moveY = Number.isFinite(dy) ? dy : 0;
  return clampRect({ ...rect, x: rect.x + moveX, y: rect.y + moveY }, source);
}

// ---------------------------------------------------------------------------------------------
// Zoom
// ---------------------------------------------------------------------------------------------

/** 1 when the crop is the largest one of its aspect ratio, 2 when it shows half as much width, and so on. */
export function zoomLevel(rect: Rect, source: Size): number {
  if (!(rect.width > 0) || !(rect.height > 0)) return 1;
  const cover = coverSize(source, rect.width / rect.height);
  return Math.max(1, cover.width / rect.width);
}

/** The zoom the crop can reach: `MAX_ZOOM`, or less where the crop would shrink below `MIN_CROP` pixels. */
export function maxZoomLevel(rect: Rect, source: Size): number {
  if (!(rect.width > 0) || !(rect.height > 0)) return 1;
  const cover = coverSize(source, rect.width / rect.height);
  return Math.max(1, Math.min(MAX_ZOOM, cover.width / MIN_CROP, cover.height / MIN_CROP));
}

/**
 * Sets the zoom level, keeping the point under `anchor` still. `anchor` is a position inside the crop,
 * from 0 to 1 on each axis (the middle by default; the pointer for the mouse wheel).
 */
export function zoomRect(rect: Rect, source: Size, zoom: number, anchor: Point = { x: 0.5, y: 0.5 }): Rect {
  if (!(rect.width > 0) || !(rect.height > 0) || !Number.isFinite(zoom)) return rect;
  const cover = coverSize(source, rect.width / rect.height);
  const level = Math.min(maxZoomLevel(rect, source), Math.max(1, zoom));
  const width = cover.width / level;
  const height = cover.height / level;
  const fx = clampNumber(anchor.x, 0, 1, 0.5);
  const fy = clampNumber(anchor.y, 0, 1, 0.5);
  return clampRect({ x: rect.x + fx * (rect.width - width), y: rect.y + fy * (rect.height - height), width, height }, source);
}

// ---------------------------------------------------------------------------------------------
// Aspect presets
// ---------------------------------------------------------------------------------------------

export type CropAspectId = 'free' | 'original' | '1:1' | '4:5' | '3:2' | '16:9' | '9:16';

export const CROP_ASPECTS: readonly { id: CropAspectId; label: string; ratio: number | null }[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: 'original', label: 'Original', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
];

/** The width ÷ height a preset asks for, or null for Free (keep the frame as it is). */
export function cropAspectRatio(id: CropAspectId, source: Size): number | null {
  if (id === 'free') return null;
  if (id === 'original') return source.width / source.height;
  return CROP_ASPECTS.find((item) => item.id === id)?.ratio ?? null;
}

/** The largest crop with the new aspect ratio, centred on the middle of the current crop. */
export function cropForAspect(rect: Rect, source: Size, aspect: number): Rect {
  return coverRect(source, aspect, rectCentre(rect));
}

// ---------------------------------------------------------------------------------------------
// Trimming a side
// ---------------------------------------------------------------------------------------------

export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface TrimResult {
  crop: Rect;
  /** The frame's new extent along the trimmed axis (its width for left and right, its height for top and bottom). */
  extent: number;
}

/**
 * Moves one side of the frame, which trims (or restores) the same amount of the photo on that side.
 * `side` is the side as the user sees it; on a flipped photo the crop side underneath is the opposite one.
 * The scale (photo pixels per frame unit) does not change, and the crop stops at the photo's edge.
 * `limits` are the frame's smallest and largest extent.
 */
export function trimRect(
  crop: Rect,
  source: Size,
  frame: Size,
  flip: { x: boolean; y: boolean },
  side: Side,
  extent: number,
  limits: { min: number; max: number },
): TrimResult {
  const horizontal = side === 'left' || side === 'right';
  const frameExtent = horizontal ? frame.width : frame.height;
  const cropExtent = horizontal ? crop.width : crop.height;
  if (!(frameExtent > 0) || !(cropExtent > 0) || !Number.isFinite(extent)) return { crop, extent: frameExtent };
  const trailing = side === 'right' || side === 'bottom';
  const cropTrailing = (horizontal ? flip.x : flip.y) ? !trailing : trailing;
  const scale = cropExtent / frameExtent;
  const sourceExtent = horizontal ? source.width : source.height;
  const start = horizontal ? crop.x : crop.y;
  // Photo pixels left beyond the crop on the side being moved.
  const room = cropTrailing ? sourceExtent - (start + cropExtent) : start;
  const maxExtent = Math.min(limits.max, (cropExtent + Math.max(0, room)) / scale);
  const minExtent = Math.max(limits.min, Math.min(MIN_CROP, sourceExtent) / scale);
  if (minExtent > maxExtent) return { crop, extent: frameExtent };
  const nextExtent = clampNumber(extent, minExtent, maxExtent, frameExtent);
  const nextCropExtent = Math.min(sourceExtent, nextExtent * scale);
  const nextStart = cropTrailing ? start : start + cropExtent - nextCropExtent;
  const next = horizontal ? { ...crop, x: nextStart, width: nextCropExtent } : { ...crop, y: nextStart, height: nextCropExtent };
  return { crop: clampRect(next, source), extent: nextExtent };
}

/**
 * The smallest and largest extent `trimRect` can give for a side: the frame's own limits, the smallest
 * crop, and the photo's edge on that side. A side that cannot move at all (an empty frame or crop, or
 * limits that leave no room) has the same extent for both. Asking `trimRect` keeps the two in step.
 */
export function trimExtents(
  crop: Rect,
  source: Size,
  frame: Size,
  flip: { x: boolean; y: boolean },
  side: Side,
  limits: { min: number; max: number },
): { min: number; max: number } {
  const least = trimRect(crop, source, frame, flip, side, -Number.MAX_VALUE, limits).extent;
  const most = trimRect(crop, source, frame, flip, side, Number.MAX_VALUE, limits).extent;
  return { min: least, max: most };
}

// ---------------------------------------------------------------------------------------------
// The crop view
// ---------------------------------------------------------------------------------------------

export interface CropViewLayout {
  /** The window that shows the crop, in the viewport's pixels. */
  window: Rect;
  /** Viewport pixels per photo pixel. */
  scale: number;
  /** Where the whole photo sits so that the crop lies exactly under the window. */
  photo: Rect;
}

/**
 * Fits the crop's window into the viewport, leaving `1 − margin` of each side free, and places the whole
 * photo under it so the crop shows through the window. Panning and zooming change the crop, and so the layout.
 */
export function cropViewLayout(source: Size, crop: Rect, viewport: Size, margin = 0.9): CropViewLayout {
  const share = clampNumber(margin, 0.1, 1, 0.9);
  const availableWidth = Math.max(1, viewport.width * share);
  const availableHeight = Math.max(1, viewport.height * share);
  const scale = crop.width > 0 && crop.height > 0 ? Math.min(availableWidth / crop.width, availableHeight / crop.height) : 1;
  const width = crop.width * scale;
  const height = crop.height * scale;
  const window = { x: (viewport.width - width) / 2, y: (viewport.height - height) / 2, width, height };
  return { window, scale, photo: { x: window.x - crop.x * scale, y: window.y - crop.y * scale, width: source.width * scale, height: source.height * scale } };
}
