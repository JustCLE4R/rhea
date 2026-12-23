// Photo Collage: the document model, layer operations, transforms, import rules, size caps and the
// memory rules for pictures. Pure: no DOM, no canvas. canvas.ts draws what this describes and photos.ts
// decodes the files (D72, D73). Rotated-rectangle maths is in geometry.ts and crop maths in crop.ts; the
// undo history, export planning and image-file checks are shared with Text to Image in @/lib.
//
// The one rule everything here protects: a photo's frame and its crop always have the same aspect
// ratio, so a photo is never stretched. The frame's height is not stored by hand; sanitizeLayer derives
// it from the width and the crop, so no operation can break the rule.

import { breakCoalescing, commit, createHistory, redo, undo, type History } from '@/lib/editor-history';
import { clampNumber, normalizeColor, normalizeRotation } from '@/lib/editor-maths';
import { safeFileName } from '@/lib/image-export';
import { imageFileProblem, mimeForKind, sniffImageKind, sniffImageSize, type ImageFileRules, type ImageKind } from '@/lib/image-input';
import {
  clampRect,
  cropAspectRatio,
  cropForAspect,
  fullRect,
  coverRect,
  panRect,
  trimExtents,
  trimRect,
  zoomRect,
  type CropAspectId,
  type Rect,
  type Side,
  type Size,
} from './crop';
import {
  alignDeltas,
  boxFromPoints,
  boxesIntersect,
  cornerGuides,
  distributeDeltas,
  frameBounds,
  pointInFrame,
  scaleFromCorner,
  sideGuides,
  snapAngle,
  snapBox,
  snapScaleFromCorner,
  snapSideExtent,
  snapTargets,
  toCanvas,
  toLocal,
  unionBounds,
  type AlignEdge,
  type Box,
  type Corner,
  type DistributeAxis,
  type FrameShape,
  type Point,
  type SnapResult,
  type SnapTargets,
} from './geometry';

// ---------------------------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------------------------

/** Photos (photo layers) in one collage. */
export const MAX_PHOTOS = 30;
/** Pictures kept in memory: the ones the collage uses plus the ones undo can bring back. Past this the oldest undo steps go. */
export const MAX_PICTURES = 36;
/** A photo is downscaled once, when it is added, so its long side is at most this (never enlarged). */
export const WORKING_SIDE = 2560;
/** Per file, checked from the header before decoding (D38 style). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILE_PIXELS = 50_000_000;
export const MIN_CANVAS_SIDE = 64;
export const MAX_CANVAS_SIDE = 8192;
export const MAX_COORDINATE = 8192;
/** The smallest side of a photo's frame, and the largest, in canvas pixels. */
export const MIN_FRAME = 16;
export const MAX_FRAME = 16384;
export const MAX_SOURCE_SIDE = 16384;
export const SNAP_THRESHOLD = 8;
/** Fit everything leaves this share of each side empty. */
export const FIT_MARGIN = 0.04;
/** A new photo is fitted inside this share of the canvas. */
export const NEW_PHOTO_FRACTION = 0.6;
export const ROTATION_SNAP = 15;
export const FALLBACK_FILE_NAME = 'photo-collage';
export const FALLBACK_PHOTO_NAME = 'Photo';
export const HEIC_MESSAGE = 'HEIC photos open only in Safari. Convert it to JPEG first.';

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type Shape = FrameShape;

export interface Border {
  /** Canvas pixels, drawn inside the shape. 0 is no border. */
  width: number;
  color: string;
}

export interface Shadow {
  enabled: boolean;
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
}

export interface PhotoLayer {
  id: string;
  /** The picture in the photo store (outside the undo history). */
  photoId: string;
  name: string;
  /** The picture's own size in pixels. */
  source: Size;
  /** The part of the picture that shows, in the picture's pixels. */
  crop: Rect;
  /** Offsets of the frame's centre from the canvas centre, in canvas pixels (D50). */
  x: number;
  y: number;
  /** The frame, in canvas pixels. `height` is derived: width × crop.height ÷ crop.width. */
  width: number;
  height: number;
  /** Degrees, −180…180, clockwise. */
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  shape: Shape;
  /** Corner radius for the rounded shape, in canvas pixels. */
  radius: number;
  border: Border;
  shadow: Shadow;
  /** 0–100. The photo, its border and its shadow fade as one. */
  opacity: number;
  hidden: boolean;
  /** Not picked or moved on the canvas; still editable from the panels. */
  locked: boolean;
}

/** What a caller may change on a layer. The frame's height follows from the width and the crop. */
export type LayerPatch = Partial<Omit<PhotoLayer, 'height'>>;

export type Background =
  | { kind: 'solid'; color: string }
  | { kind: 'gradient'; from: string; to: string; angle: number }
  | { kind: 'transparent' };

export type SizePreset = 'square' | 'story' | 'link' | 'banner' | 'a4' | 'photo' | 'custom';

export interface SizeSettings {
  preset: SizePreset;
  width: number;
  height: number;
}

export interface Doc {
  size: SizeSettings;
  background: Background;
  /** Bottom to top. */
  layers: PhotoLayer[];
}

export const SIZE_PRESETS: readonly { id: SizePreset; label: string; width: number; height: number }[] = [
  { id: 'square', label: 'Square 1080 × 1080', width: 1080, height: 1080 },
  { id: 'story', label: 'Story 1080 × 1920', width: 1080, height: 1920 },
  { id: 'link', label: 'Link preview 1200 × 630', width: 1200, height: 630 },
  { id: 'banner', label: 'Banner 1500 × 500', width: 1500, height: 500 },
  { id: 'a4', label: 'A4 at 300 dpi 2480 × 3508', width: 2480, height: 3508 },
  { id: 'photo', label: '4 × 6 in at 300 dpi 1800 × 1200', width: 1800, height: 1200 },
  { id: 'custom', label: 'Custom size', width: 0, height: 0 },
];

// ---------------------------------------------------------------------------------------------
// Defaults and sanitizing
// ---------------------------------------------------------------------------------------------

const DEFAULT_BORDER: Border = { width: 0, color: '#ffffff' };
const DEFAULT_SHADOW: Shadow = { enabled: false, color: '#00000073', blur: 24, offsetX: 0, offsetY: 8 };
const DEFAULT_RADIUS = 24;
const MAX_RADIUS = 5000;
const MAX_BORDER = 200;
const MAX_NAME_LENGTH = 80;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function round3(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

function isShape(value: unknown): value is Shape {
  return value === 'rectangle' || value === 'rounded' || value === 'ellipse';
}

function cleanName(value: unknown, fallback: string): string {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : '';
  return text === '' ? fallback : text;
}

function sanitizeSource(value: unknown, fallback: Size | undefined): Size {
  const record = isRecord(value) ? value : {};
  return {
    width: Math.round(clampNumber(record.width, 1, MAX_SOURCE_SIDE, fallback?.width ?? 1)),
    height: Math.round(clampNumber(record.height, 1, MAX_SOURCE_SIDE, fallback?.height ?? 1)),
  };
}

function sanitizeBorder(value: unknown, fallback: Border): Border {
  if (!isRecord(value)) return fallback;
  return { width: clampNumber(value.width, 0, MAX_BORDER, fallback.width), color: normalizeColor(value.color, fallback.color) };
}

function sanitizeShadow(value: unknown, fallback: Shadow): Shadow {
  if (!isRecord(value)) return fallback;
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : fallback.enabled,
    color: normalizeColor(value.color, fallback.color),
    blur: clampNumber(value.blur, 0, 300, fallback.blur),
    offsetX: clampNumber(value.offsetX, -1000, 1000, fallback.offsetX),
    offsetY: clampNumber(value.offsetY, -1000, 1000, fallback.offsetY),
  };
}

/**
 * The frame widths a crop allows: both sides at least `MIN_FRAME`, neither above `MAX_FRAME`. A crop more
 * than 1024 times wider than high (or the other way round) cannot have both, so the small side wins.
 */
export function frameWidthLimits(crop: Rect): { min: number; max: number } {
  const aspect = crop.width / crop.height;
  const min = Math.max(MIN_FRAME, MIN_FRAME * aspect);
  return { min, max: Math.max(min, Math.min(MAX_FRAME, MAX_FRAME * aspect)) };
}

/**
 * Merges a patch into a layer and forces every field into range, so no input can produce an invalid
 * layer. The frame's height is derived here: width × crop.height ÷ crop.width.
 */
export function sanitizeLayer(base: Partial<PhotoLayer>, patch: LayerPatch = {}): PhotoLayer {
  const merged: Partial<PhotoLayer> = { ...base, ...patch };
  const source = sanitizeSource(merged.source, base.source);
  const crop = clampRect(merged.crop, source);
  const limits = frameWidthLimits(crop);
  const fallbackWidth = clampNumber(base.width, limits.min, limits.max, clampNumber(crop.width, limits.min, limits.max, limits.min));
  // Round first, then clamp, so rounding can never take a frame below its smallest size.
  const requested = typeof merged.width === 'number' && Number.isFinite(merged.width) ? round3(merged.width) : fallbackWidth;
  const width = Math.min(limits.max, Math.max(limits.min, requested));
  const border = base.border ?? DEFAULT_BORDER;
  const shadow = base.shadow ?? DEFAULT_SHADOW;
  return {
    id: typeof merged.id === 'string' && merged.id !== '' ? merged.id : 'l0',
    photoId: typeof merged.photoId === 'string' ? merged.photoId : '',
    name: cleanName(merged.name, FALLBACK_PHOTO_NAME),
    source,
    crop,
    x: round3(clampNumber(merged.x, -MAX_COORDINATE, MAX_COORDINATE, clampNumber(base.x, -MAX_COORDINATE, MAX_COORDINATE, 0))),
    y: round3(clampNumber(merged.y, -MAX_COORDINATE, MAX_COORDINATE, clampNumber(base.y, -MAX_COORDINATE, MAX_COORDINATE, 0))),
    width,
    height: (width * crop.height) / crop.width,
    rotation: round3(normalizeRotation(clampNumber(merged.rotation, -100000, 100000, base.rotation ?? 0))),
    flipX: typeof merged.flipX === 'boolean' ? merged.flipX : false,
    flipY: typeof merged.flipY === 'boolean' ? merged.flipY : false,
    shape: isShape(merged.shape) ? merged.shape : (base.shape ?? 'rectangle'),
    radius: clampNumber(merged.radius, 0, MAX_RADIUS, base.radius ?? DEFAULT_RADIUS),
    border: sanitizeBorder(merged.border, border),
    shadow: sanitizeShadow(merged.shadow, shadow),
    opacity: clampNumber(merged.opacity, 0, 100, base.opacity ?? 100),
    hidden: typeof merged.hidden === 'boolean' ? merged.hidden : false,
    locked: typeof merged.locked === 'boolean' ? merged.locked : false,
  };
}

export function createDocument(): Doc {
  return { size: { preset: 'square', width: 1080, height: 1080 }, background: { kind: 'solid', color: '#ffffff' }, layers: [] };
}

export function sanitizeBackground(value: unknown, fallback: Background): Background {
  if (!isRecord(value)) return fallback;
  switch (value.kind) {
    case 'transparent':
      return { kind: 'transparent' };
    case 'solid':
      return { kind: 'solid', color: normalizeColor(value.color, fallback.kind === 'solid' ? fallback.color : '#ffffff') };
    case 'gradient': {
      const base = fallback.kind === 'gradient' ? fallback : { from: '#6366f1', to: '#ec4899', angle: 135 };
      return { kind: 'gradient', from: normalizeColor(value.from, base.from), to: normalizeColor(value.to, base.to), angle: clampNumber(value.angle, 0, 360, base.angle) };
    }
    default:
      return fallback;
  }
}

// ---------------------------------------------------------------------------------------------
// Layers (every operation returns the same document object when nothing changes)
// ---------------------------------------------------------------------------------------------

export function nextLayerId(layers: readonly PhotoLayer[]): string {
  let max = 0;
  for (const layer of layers) {
    const match = /^l(\d+)$/.exec(layer.id);
    if (match?.[1]) max = Math.max(max, Number(match[1]));
  }
  return `l${max + 1}`;
}

export function findLayer(doc: Doc, id: string | null): PhotoLayer | null {
  if (id === null) return null;
  return doc.layers.find((layer) => layer.id === id) ?? null;
}

/** A layer's name for the layer list and for screen readers. */
export function layerLabel(layer: PhotoLayer): string {
  return layer.name;
}

/** Picture ids are `p1`, `p2`, … in the order they were added; they are never reused while the page is open. */
export function pictureId(number: number): string {
  return `p${number}`;
}

/** The number in a picture id, or 0 for an id that is not one of ours. */
export function pictureNumber(id: string): number {
  const match = /^p(\d+)$/.exec(id);
  return match?.[1] ? Number(match[1]) : 0;
}

export interface PhotoInfo {
  photoId: string;
  name: string;
  /** The picture's size after the working-size downscale. */
  width: number;
  height: number;
}

/**
 * Puts a photo on the canvas: centred, fitted inside about 60% of the canvas and never enlarged,
 * nudged a little from the one before. Returns `id: null` at the photo cap or for an empty picture.
 */
export function addPhotoLayer(doc: Doc, photo: PhotoInfo): { doc: Doc; id: string | null } {
  if (doc.layers.length >= MAX_PHOTOS || !(photo.width > 0) || !(photo.height > 0)) return { doc, id: null };
  const id = nextLayerId(doc.layers);
  const fit = Math.min(1, (doc.size.width * NEW_PHOTO_FRACTION) / photo.width, (doc.size.height * NEW_PHOTO_FRACTION) / photo.height);
  const offset = (doc.layers.length % 6) * 24;
  const source = { width: photo.width, height: photo.height };
  const layer = sanitizeLayer({ id, photoId: photo.photoId, name: photo.name, source, crop: fullRect(source), width: photo.width * fit, x: offset, y: offset });
  return { doc: { ...doc, layers: [...doc.layers, layer] }, id };
}

/** Copies each chosen layer just above itself, sharing its picture. Stops at the photo cap. */
export function duplicateLayers(doc: Doc, ids: readonly string[]): { doc: Doc; ids: string[] } {
  const chosen = new Set(ids);
  const layers: PhotoLayer[] = [];
  const copies: PhotoLayer[] = [];
  for (const layer of doc.layers) {
    layers.push(layer);
    if (!chosen.has(layer.id) || doc.layers.length + copies.length >= MAX_PHOTOS) continue;
    // The id must be new among every layer, the ones still to come included.
    const id = nextLayerId([...doc.layers, ...copies]);
    const copy = sanitizeLayer(layer, { id, x: layer.x + 24, y: layer.y + 24 });
    layers.push(copy);
    copies.push(copy);
  }
  return copies.length === 0 ? { doc, ids: [] } : { doc: { ...doc, layers }, ids: copies.map((copy) => copy.id) };
}

export function deleteLayers(doc: Doc, ids: readonly string[]): Doc {
  const doomed = new Set(ids);
  if (!doc.layers.some((layer) => doomed.has(layer.id))) return doc;
  return { ...doc, layers: doc.layers.filter((layer) => !doomed.has(layer.id)) };
}

/** What to select after deleting `ids`: the layer above the topmost deleted one, else the one below it, else nothing. */
export function selectionAfterDelete(doc: Doc, ids: readonly string[]): string[] {
  const doomed = new Set(ids);
  let top = -1;
  doc.layers.forEach((layer, index) => {
    if (doomed.has(layer.id)) top = index;
  });
  if (top === -1) return [];
  const above = doc.layers.slice(top + 1).find((layer) => !doomed.has(layer.id));
  const below = doc.layers.slice(0, top).reverse().find((layer) => !doomed.has(layer.id));
  const neighbour = above ?? below;
  return neighbour ? [neighbour.id] : [];
}

export type StackDirection = 'forward' | 'backward' | 'front' | 'back';

/** Changes the stacking order of the chosen layers, keeping their order among themselves. */
export function stackLayers(doc: Doc, ids: readonly string[], direction: StackDirection): Doc {
  const chosen = new Set(ids);
  if (!doc.layers.some((layer) => chosen.has(layer.id))) return doc;
  let layers = [...doc.layers];
  if (direction === 'front') {
    layers = [...layers.filter((layer) => !chosen.has(layer.id)), ...layers.filter((layer) => chosen.has(layer.id))];
  } else if (direction === 'back') {
    layers = [...layers.filter((layer) => chosen.has(layer.id)), ...layers.filter((layer) => !chosen.has(layer.id))];
  } else if (direction === 'forward') {
    for (let index = layers.length - 2; index >= 0; index -= 1) {
      const here = layers[index];
      const above = layers[index + 1];
      if (here && above && chosen.has(here.id) && !chosen.has(above.id)) [layers[index], layers[index + 1]] = [above, here];
    }
  } else {
    for (let index = 1; index < layers.length; index += 1) {
      const here = layers[index];
      const below = layers[index - 1];
      if (here && below && chosen.has(here.id) && !chosen.has(below.id)) [layers[index], layers[index - 1]] = [below, here];
    }
  }
  return layers.every((layer, index) => layer === doc.layers[index]) ? doc : { ...doc, layers };
}

/** Puts a sanitized layer in place of the one with its id, returning the same document if nothing differs. */
function swapLayer(doc: Doc, next: PhotoLayer): Doc {
  const index = doc.layers.findIndex((item) => item.id === next.id);
  const current = doc.layers[index];
  if (index === -1 || !current || JSON.stringify(next) === JSON.stringify(current)) return doc;
  const layers = [...doc.layers];
  layers[index] = next;
  return { ...doc, layers };
}

/** Swaps in a changed layer (found by its id), sanitizing it again so a hand-built layer cannot break the rules. */
export function replaceLayer(doc: Doc, layer: PhotoLayer): Doc {
  const current = findLayer(doc, layer.id);
  return current ? swapLayer(doc, sanitizeLayer(current, layer)) : doc;
}

export function updateLayer(doc: Doc, id: string, patch: LayerPatch): Doc {
  const current = findLayer(doc, id);
  return current ? swapLayer(doc, sanitizeLayer(current, { ...patch, id: current.id })) : doc;
}

/** The same patch on several layers (hide, lock, opacity, border and so on). */
export function updateLayers(doc: Doc, ids: readonly string[], patch: LayerPatch): Doc {
  let next = doc;
  for (const id of ids) next = updateLayer(next, id, patch);
  return next;
}

/** The chosen layers that exist and are not locked: the ones the canvas moves. */
export function movableIds(doc: Doc, ids: readonly string[]): string[] {
  return doc.layers.filter((layer) => ids.includes(layer.id) && !layer.locked).map((layer) => layer.id);
}

/** Puts each layer at its starting position plus (dx, dy). `origins` are the positions when the drag began. */
export function translateLayers(doc: Doc, origins: readonly { id: string; x: number; y: number }[], dx: number, dy: number): Doc {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return doc;
  let next = doc;
  for (const origin of origins) next = updateLayer(next, origin.id, { x: origin.x + dx, y: origin.y + dy });
  return next;
}

/** Moves the unlocked chosen layers by (dx, dy), as the arrow keys do. */
export function nudgeLayers(doc: Doc, ids: readonly string[], dx: number, dy: number): Doc {
  const movable = movableIds(doc, ids);
  return translateLayers(
    doc,
    movable.flatMap((id) => {
      const layer = findLayer(doc, id);
      return layer ? [{ id, x: layer.x, y: layer.y }] : [];
    }),
    dx,
    dy,
  );
}

// ---------------------------------------------------------------------------------------------
// Transforms on one layer (these take and return a layer; replaceLayer puts it back in the document)
// ---------------------------------------------------------------------------------------------

/** Sets the frame's width or height; the other follows, so the photo is never stretched. The centre stays. */
export function resizeLayer(layer: PhotoLayer, size: { width?: number; height?: number }): PhotoLayer {
  const aspect = layer.crop.width / layer.crop.height;
  if (typeof size.width === 'number' && Number.isFinite(size.width)) return sanitizeLayer(layer, { width: size.width });
  if (typeof size.height === 'number' && Number.isFinite(size.height)) return sanitizeLayer(layer, { width: size.height * aspect });
  return layer;
}

/** Drags a corner handle: the frame scales in proportion. `pointer` is a canvas point; Alt scales about the centre. */
export function scaleLayerFromCorner(layer: PhotoLayer, corner: Corner, pointer: Point, fromCentre = false): PhotoLayer {
  const limits = frameWidthLimits(layer.crop);
  const frame = scaleFromCorner(layer, corner, pointer, { minWidth: limits.min, maxWidth: limits.max, fromCentre });
  return sanitizeLayer(layer, { x: frame.x, y: frame.y, width: frame.width });
}

/** The frame's smallest and largest extent along a side being trimmed. */
const TRIM_LIMITS = { min: MIN_FRAME, max: MAX_FRAME };

/**
 * The extent an edge handle dragged to a canvas point asks for: the frame's new width (left, right) or its
 * new height (top, bottom), measured from the opposite side. Rotation is respected: at 90° the right-hand
 * handle sits at the bottom, and dragging it asks for a new height as seen on the canvas.
 */
export function trimExtentAt(layer: PhotoLayer, side: Side, pointer: Point): number {
  const local = toLocal(layer, pointer);
  switch (side) {
    case 'right':
      return local.x + layer.width / 2;
    case 'left':
      return layer.width / 2 - local.x;
    case 'bottom':
      return local.y + layer.height / 2;
    case 'top':
      return layer.height / 2 - local.y;
  }
}

/**
 * Drags an edge handle: the frame and the crop change together, so that side of the photo is trimmed
 * (or shown again). `extent` is the frame's new width (left, right) or height (top, bottom). The opposite
 * side stays where it is, and the trim stops at the photo's own edge.
 */
export function trimLayer(layer: PhotoLayer, side: Side, extent: number): PhotoLayer {
  const result = trimRect(layer.crop, layer.source, layer, { x: layer.flipX, y: layer.flipY }, side, extent, TRIM_LIMITS);
  const horizontal = side === 'left' || side === 'right';
  const grow = result.extent - (horizontal ? layer.width : layer.height);
  const shift = (side === 'right' || side === 'bottom' ? grow : -grow) / 2;
  const centre = toCanvas(layer, horizontal ? { x: shift, y: 0 } : { x: 0, y: shift });
  return sanitizeLayer(layer, { crop: result.crop, width: horizontal ? result.extent : layer.width, x: centre.x, y: centre.y });
}

/** Rotates about the centre; `snap` rounds to 15° (Shift on the handle). */
export function rotateLayer(layer: PhotoLayer, degrees: number, snap = false): PhotoLayer {
  if (!Number.isFinite(degrees)) return layer;
  return sanitizeLayer(layer, { rotation: snap ? snapAngle(degrees, ROTATION_SNAP) : degrees });
}

export function flipLayer(layer: PhotoLayer, axis: 'horizontal' | 'vertical'): PhotoLayer {
  return axis === 'horizontal' ? sanitizeLayer(layer, { flipX: !layer.flipX }) : sanitizeLayer(layer, { flipY: !layer.flipY });
}

// --- crop -----------------------------------------------------------------------------------

/** Changes the crop to one with a new aspect ratio and sizes the frame to match, keeping its area. */
function reframe(layer: PhotoLayer, crop: Rect): PhotoLayer {
  const aspect = crop.width / crop.height;
  const area = layer.width * layer.height;
  return sanitizeLayer(layer, { crop, width: Math.sqrt(area * aspect) });
}

/** Pans the photo inside the frame by (dx, dy) photo pixels. The frame does not change. */
export function panLayerCrop(layer: PhotoLayer, dx: number, dy: number): PhotoLayer {
  return sanitizeLayer(layer, { crop: panRect(layer.crop, layer.source, dx, dy) });
}

/** Zooms the photo inside the frame (1 = the whole of the largest crop). `anchor` is a position in the frame, 0–1 on each axis. */
export function zoomLayerCrop(layer: PhotoLayer, zoom: number, anchor?: Point): PhotoLayer {
  return sanitizeLayer(layer, { crop: zoomRect(layer.crop, layer.source, zoom, anchor) });
}

/** A crop preset: the largest crop of that shape, re-centred, in a frame of about the same area. Free changes nothing. */
export function setLayerAspect(layer: PhotoLayer, id: CropAspectId): PhotoLayer {
  const ratio = cropAspectRatio(id, layer.source);
  if (ratio === null) return layer;
  return reframe(layer, cropForAspect(layer.crop, layer.source, ratio));
}

/** Shows the whole photo again, in a frame of about the same area. */
export function resetLayerCrop(layer: PhotoLayer): PhotoLayer {
  return reframe(layer, fullRect(layer.source));
}

/** Sets the crop by its box in photo pixels; the scale does not change, so the frame follows the crop. */
export function setLayerCropRect(layer: PhotoLayer, rect: Partial<Rect>): PhotoLayer {
  const crop = clampRect({ ...layer.crop, ...rect }, layer.source);
  const scale = layer.crop.width / layer.width;
  return sanitizeLayer(layer, { crop, width: crop.width / scale });
}

/** Photo pixels visible per frame pixel; below 1 the photo is enlarged on the canvas. */
export function cropScale(layer: PhotoLayer): number {
  return layer.crop.width / layer.width;
}

// ---------------------------------------------------------------------------------------------
// Selection and hit testing
// ---------------------------------------------------------------------------------------------

/** Keeps the ids that still name a layer (after an undo or a delete), without repeats. */
export function normalizeSelection(doc: Doc, ids: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const id of ids) {
    if (doc.layers.some((layer) => layer.id === id)) seen.add(id);
  }
  return [...seen];
}

export function toggleSelection(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

/** The topmost visible, unlocked layer under a canvas point, respecting rotation and shape. */
export function hitTest(doc: Doc, point: Point): string | null {
  for (let index = doc.layers.length - 1; index >= 0; index -= 1) {
    const layer = doc.layers[index];
    if (!layer || layer.hidden || layer.locked) continue;
    if (pointInFrame(layer, point, layer.shape, layer.radius)) return layer.id;
  }
  return null;
}

/** Visible, unlocked layers whose frames overlap a selection box dragged between two canvas points, bottom to top. */
export function marqueeSelect(doc: Doc, from: Point, to: Point): string[] {
  const box = boxFromPoints(from, to);
  return doc.layers.filter((layer) => !layer.hidden && !layer.locked && boxesIntersect(frameBounds(layer), box)).map((layer) => layer.id);
}

/** The box around the chosen layers, or null when none exist. */
export function selectionBounds(doc: Doc, ids: readonly string[]): Box | null {
  return unionBounds(doc.layers.filter((layer) => ids.includes(layer.id)).map((layer) => frameBounds(layer)));
}

// ---------------------------------------------------------------------------------------------
// Snapping, align and distribute
// ---------------------------------------------------------------------------------------------

export interface MoveSnap {
  /** The movement to apply, snapping included. */
  dx: number;
  dy: number;
  guidesX: number[];
  guidesY: number[];
}

/**
 * The lines a layer being moved or resized snaps to: the canvas edges and centre lines, and the edges and
 * centres of every other visible layer. The layers in `excluded` are the ones being dragged.
 */
function snapLines(doc: Doc, excluded: readonly string[]): SnapTargets {
  const others = doc.layers.filter((layer) => !excluded.includes(layer.id) && !layer.hidden).map((layer) => frameBounds(layer));
  return snapTargets(others, doc.size.width, doc.size.height);
}

/**
 * Where a drag of the chosen layers by (dx, dy) ends up once it snaps to the canvas edges and centre
 * lines and to the edges and centres of the other visible layers. `doc` is the document as the drag
 * began; `threshold` is in canvas pixels (8 screen pixels ÷ the view scale).
 */
export function snapMove(doc: Doc, ids: readonly string[], dx: number, dy: number, threshold: number): MoveSnap {
  const moving = doc.layers.filter((layer) => ids.includes(layer.id));
  const start = unionBounds(moving.map((layer) => frameBounds(layer)));
  if (!start || !Number.isFinite(dx) || !Number.isFinite(dy)) return { dx: Number.isFinite(dx) ? dx : 0, dy: Number.isFinite(dy) ? dy : 0, guidesX: [], guidesY: [] };
  const moved: Box = { minX: start.minX + dx, maxX: start.maxX + dx, minY: start.minY + dy, maxY: start.maxY + dy };
  const snap: SnapResult = snapBox(moved, snapLines(doc, ids), threshold);
  return { dx: dx + snap.dx, dy: dy + snap.dy, guidesX: snap.guidesX, guidesY: snap.guidesY };
}

export interface ResizeSnap {
  /** The layer as the drag leaves it, snapping included. */
  layer: PhotoLayer;
  /** The lines the edges that moved now sit on, for drawing guides. */
  guidesX: number[];
  guidesY: number[];
}

/**
 * Drags a corner handle with snapping (D74): like `scaleLayerFromCorner`, but the two edges that meet at the
 * dragged corner snap to the same lines a move snaps to. The shape never changes, so when both edges are near
 * a line the nearer one snaps and the other lands where the shape puts it. `doc` is the document as the drag
 * began and `layer` the layer in it; `threshold` is in canvas pixels. Snapping happens only when the layer's
 * rotation is a multiple of 90°. Alt (scaling from the centre) is `scaleLayerFromCorner`, which does not snap.
 */
export function snapScaleLayer(doc: Doc, layer: PhotoLayer, corner: Corner, pointer: Point, threshold: number): ResizeSnap {
  const limits = frameWidthLimits(layer.crop);
  const targets = snapLines(doc, [layer.id]);
  const frame = snapScaleFromCorner(layer, corner, pointer, { minWidth: limits.min, maxWidth: limits.max }, targets, threshold);
  const next = sanitizeLayer(layer, { x: frame.x, y: frame.y, width: frame.width });
  // Guides come from the layer as it ends up, rounding included: a line gets one only if an edge really sits on it.
  return { layer: next, ...cornerGuides(next, corner, targets) };
}

/**
 * Drags an edge handle with snapping (D74): like `trimLayer`, but the moving edge snaps to the same lines a
 * move snaps to. A line the trim cannot reach (the photo's own edge, or the frame's size limits, is in the
 * way) is not snapped to. Snapping happens only when the layer's rotation is a multiple of 90°; at 90° the
 * right-hand handle moves the bottom edge, and that is the edge that snaps.
 */
export function snapTrimLayer(doc: Doc, layer: PhotoLayer, side: Side, pointer: Point, threshold: number): ResizeSnap {
  const targets = snapLines(doc, [layer.id]);
  const range = trimExtents(layer.crop, layer.source, layer, { x: layer.flipX, y: layer.flipY }, side, TRIM_LIMITS);
  const extent = snapSideExtent(layer, side, trimExtentAt(layer, side, pointer), range, targets, threshold);
  const next = trimLayer(layer, side, extent);
  return { layer: next, ...sideGuides(next, side, targets) };
}

/** Aligns the unlocked chosen layers to the selection's edge, or to the canvas when only one layer is chosen. */
export function alignLayers(doc: Doc, ids: readonly string[], edge: AlignEdge): Doc {
  const layers = doc.layers.filter((layer) => movableIds(doc, ids).includes(layer.id));
  if (layers.length === 0) return doc;
  const boxes = layers.map((layer) => frameBounds(layer));
  const reference: Box | null =
    layers.length === 1 ? { minX: -doc.size.width / 2, maxX: doc.size.width / 2, minY: -doc.size.height / 2, maxY: doc.size.height / 2 } : unionBounds(boxes);
  if (!reference) return doc;
  const deltas = alignDeltas(boxes, edge, reference);
  let next = doc;
  layers.forEach((layer, index) => {
    const delta = deltas[index];
    if (delta) next = updateLayer(next, layer.id, { x: layer.x + delta.x, y: layer.y + delta.y });
  });
  return next;
}

/** Spreads three or more unlocked layers so the gaps between them are equal; the outer two stay put. */
export function distributeLayers(doc: Doc, ids: readonly string[], axis: DistributeAxis): Doc {
  const layers = doc.layers.filter((layer) => movableIds(doc, ids).includes(layer.id));
  if (layers.length < 3) return doc;
  const deltas = distributeDeltas(
    layers.map((layer) => frameBounds(layer)),
    axis,
  );
  let next = doc;
  layers.forEach((layer, index) => {
    const delta = deltas[index] ?? 0;
    next = updateLayer(next, layer.id, axis === 'horizontal' ? { x: layer.x + delta } : { y: layer.y + delta });
  });
  return next;
}

// ---------------------------------------------------------------------------------------------
// Canvas size, background, Fit everything and Fill canvas
// ---------------------------------------------------------------------------------------------

/** Picks a preset (its size replaces the stored size) or switches to custom. Layers keep their centre offsets, so the arrangement stays centred. */
export function setSizePreset(doc: Doc, preset: SizePreset): Doc {
  const def = SIZE_PRESETS.find((item) => item.id === preset);
  if (!def) return doc;
  const width = def.width > 0 ? def.width : doc.size.width;
  const height = def.height > 0 ? def.height : doc.size.height;
  if (doc.size.preset === preset && doc.size.width === width && doc.size.height === height) return doc;
  return { ...doc, size: { preset, width, height } };
}

/** Any edit of the width or height makes the size custom. */
export function setCustomSize(doc: Doc, width: number, height: number): Doc {
  const w = Math.round(clampNumber(width, MIN_CANVAS_SIDE, MAX_CANVAS_SIDE, doc.size.width));
  const h = Math.round(clampNumber(height, MIN_CANVAS_SIDE, MAX_CANVAS_SIDE, doc.size.height));
  if (doc.size.preset === 'custom' && doc.size.width === w && doc.size.height === h) return doc;
  return { ...doc, size: { preset: 'custom', width: w, height: h } };
}

/** Portrait to landscape and back. */
export function swapOrientation(doc: Doc): Doc {
  if (doc.size.width === doc.size.height) return doc;
  return { ...doc, size: { preset: 'custom', width: doc.size.height, height: doc.size.width } };
}

export function updateBackground(doc: Doc, background: Background): Doc {
  const next = sanitizeBackground(background, doc.background);
  return JSON.stringify(next) === JSON.stringify(doc.background) ? doc : { ...doc, background: next };
}

/** A layer scaled about a point: position, frame and every effect length by `factor`. */
function scaleLayerAbout(layer: PhotoLayer, centre: Point, factor: number): PhotoLayer {
  return sanitizeLayer(layer, {
    x: (layer.x - centre.x) * factor,
    y: (layer.y - centre.y) * factor,
    width: layer.width * factor,
    radius: round3(layer.radius * factor),
    border: { ...layer.border, width: round3(layer.border.width * factor) },
    shadow: { ...layer.shadow, blur: round3(layer.shadow.blur * factor), offsetX: round3(layer.shadow.offsetX * factor), offsetY: round3(layer.shadow.offsetY * factor) },
  });
}

/**
 * Scales and moves all layers together, as one picture, so the visible ones fit inside the canvas
 * with a small margin. Borders, radii and shadows scale with them. Nothing changes without a visible layer.
 */
export function fitEverything(doc: Doc): Doc {
  const union = unionBounds(doc.layers.filter((layer) => !layer.hidden).map((layer) => frameBounds(layer)));
  if (!union) return doc;
  const width = union.maxX - union.minX;
  const height = union.maxY - union.minY;
  if (!(width > 0) || !(height > 0)) return doc;
  const factor = Math.min((doc.size.width * (1 - 2 * FIT_MARGIN)) / width, (doc.size.height * (1 - 2 * FIT_MARGIN)) / height);
  if (!Number.isFinite(factor) || factor <= 0) return doc;
  const centre = { x: (union.minX + union.maxX) / 2, y: (union.minY + union.maxY) / 2 };
  const layers = doc.layers.map((layer) => scaleLayerAbout(layer, centre, factor));
  return JSON.stringify(layers) === JSON.stringify(doc.layers) ? doc : { ...doc, layers };
}

/**
 * Makes a photo cover the whole canvas with a centred crop (a rectangle, not rotated) and sends it to the back.
 * Flips, border, shadow and opacity are the user's and stay.
 */
export function fillCanvas(doc: Doc, id: string): Doc {
  const layer = findLayer(doc, id);
  if (!layer) return doc;
  const crop = coverRect(layer.source, doc.size.width / doc.size.height);
  const filled = sanitizeLayer(layer, { crop, x: 0, y: 0, width: doc.size.width, rotation: 0, shape: 'rectangle' });
  return stackLayers(replaceLayer(doc, filled), [id], 'back');
}

// ---------------------------------------------------------------------------------------------
// Adding photos: what to accept, how big to keep it, what to tell the user
// ---------------------------------------------------------------------------------------------

export const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/avif', 'image/heic'] as const;

export const PHOTO_FILE_RULES: ImageFileRules = {
  types: PHOTO_TYPES,
  typeLabel: 'a PNG, JPEG, WebP, GIF, BMP, AVIF or HEIC photo',
  noun: 'a photo',
  maxBytes: MAX_FILE_BYTES,
  maxPixels: MAX_FILE_PIXELS,
};

export type SkipReason = 'not-picture' | 'rejected' | 'over-cap' | 'decode';

/** `width` and `height` come from the header; they are null only for a HEIC whose size could not be read (the browser reads it, if it can open it). */
export type PhotoVerdict =
  | { ok: true; kind: ImageKind; width: number | null; height: number | null }
  | { ok: false; reason: SkipReason; message: string };

/**
 * Decides from a file's first bytes whether to try opening it: what it really is (not what its name or
 * type says), and the size and pixel caps from the header, before any decoding.
 */
export function classifyPhotoFile(file: { name: string; size: number }, head: Uint8Array): PhotoVerdict {
  const kind = sniffImageKind(head);
  if (!kind) return { ok: false, reason: 'not-picture', message: `${file.name} is not a picture.` };
  const header = sniffImageSize(head);
  if (!header && kind === 'heic' && file.size > 0 && file.size <= MAX_FILE_BYTES) return { ok: true, kind, width: null, height: null };
  const problem = imageFileProblem({ name: file.name, type: mimeForKind(kind), size: file.size }, header, PHOTO_FILE_RULES);
  if (problem || !header) return { ok: false, reason: 'rejected', message: problem ?? `${file.name} could not be read as a picture. It may be damaged.` };
  return { ok: true, kind, width: header.width, height: header.height };
}

/** The size a photo is kept at: its long side at most `WORKING_SIDE`, never enlarged. */
export function workingSize(width: number, height: number, maxSide = WORKING_SIDE): { width: number; height: number; scaled: boolean } {
  const w = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
  const h = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));
  const long = Math.max(w, h);
  if (long <= maxSide) return { width: w, height: h, scaled: false };
  const factor = maxSide / long;
  return { width: Math.max(1, Math.round(w * factor)), height: Math.max(1, Math.round(h * factor)), scaled: true };
}

/** The layer name for a file: its name without the extension. */
export function photoNameFromFile(fileName: string): string {
  return cleanName(fileName.replace(/\.[^./\\]{1,6}$/, ''), FALLBACK_PHOTO_NAME);
}

/** What went wrong when a browser could not decode a file it was told to open. */
export function decodeProblem(kind: ImageKind | null, fileName: string): string {
  if (kind === 'heic') return HEIC_MESSAGE;
  if (kind === 'avif') return `${fileName} is an AVIF picture, which this browser cannot open.`;
  return `${fileName} could not be decoded. It may be damaged.`;
}

export interface ImportSkip {
  name: string;
  reason: SkipReason;
  message: string;
}

export interface ImportOutcome {
  added: number;
  skipped: ImportSkip[];
}

const MAX_LISTED_PROBLEMS = 4;

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** One status line and the list of problems for an import, in plain words. Files that are not pictures are counted, not listed. */
export function summariseImport(outcome: ImportOutcome): { status: string; problems: string[] } {
  const status = outcome.added === 0 ? '' : `Added ${outcome.added} ${plural(outcome.added, 'photo', 'photos')}.`;
  const problems: string[] = [];
  const notPictures = outcome.skipped.filter((skip) => skip.reason === 'not-picture').length;
  if (notPictures > 0) problems.push(`${notPictures} ${plural(notPictures, 'file', 'files')} skipped: ${plural(notPictures, 'not a picture', 'not pictures')}`);
  const overCap = outcome.skipped.filter((skip) => skip.reason === 'over-cap').length;
  if (overCap > 0) problems.push(`${overCap} ${plural(overCap, 'photo', 'photos')} skipped: a collage holds at most ${MAX_PHOTOS} photos`);
  const others = outcome.skipped.filter((skip) => skip.reason === 'rejected' || skip.reason === 'decode');
  // A message that does not begin with the file name (the HEIC one) gets it in front, so each line says which file.
  for (const skip of others.slice(0, MAX_LISTED_PROBLEMS)) problems.push(skip.message.startsWith(skip.name) ? skip.message : `${skip.name}: ${skip.message}`);
  if (others.length > MAX_LISTED_PROBLEMS) problems.push(`and ${others.length - MAX_LISTED_PROBLEMS} more could not be added.`);
  return { status, problems };
}

/** Whether a decoded picture of this size may be used (the header check cannot see a HEIC's size). */
export function pictureSizeProblem(name: string, width: number, height: number): string | null {
  if (!(width > 0) || !(height > 0)) return `${name} could not be read as a picture. It may be damaged.`;
  if (width * height > MAX_FILE_PIXELS) return `${name} is ${width} × ${height} px (${((width * height) / 1_000_000).toFixed(1)} MP). The limit is ${MAX_FILE_PIXELS / 1_000_000} MP; shrink it first.`;
  return null;
}

// ---------------------------------------------------------------------------------------------
// Export and the scale rule
// ---------------------------------------------------------------------------------------------

/** Lengths in device pixels at an export scale (D73: every effect length is in canvas pixels × the scale). */
export interface EffectLengths {
  /** Border width. */
  border: number;
  /** Corner radius of a rounded photo, kept inside half the shorter side. */
  radius: number;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

/**
 * The border, corner radius and shadow of a layer in device pixels at `scale`. A 3× export multiplies
 * every one of them by 3, so it looks like the preview, only sharper. Shadow lengths are zero when the
 * shadow is off.
 */
export function effectLengths(layer: PhotoLayer, scale: number): EffectLengths {
  const factor = clampNumber(scale, 0, 16, 1);
  const radius = layer.shape === 'rounded' ? Math.min(layer.radius, layer.width / 2, layer.height / 2) : 0;
  return {
    border: layer.border.width * factor,
    radius: radius * factor,
    shadowBlur: layer.shadow.enabled ? layer.shadow.blur * factor : 0,
    shadowOffsetX: layer.shadow.enabled ? layer.shadow.offsetX * factor : 0,
    shadowOffsetY: layer.shadow.enabled ? layer.shadow.offsetY * factor : 0,
  };
}

/** The file name of an export. Batch 3.11 names it after the first caption; until then it is fixed. */
export function exportFileName(extension: string): string {
  return safeFileName('', FALLBACK_FILE_NAME, extension);
}

/** How strong a colour is, 0–100, from its alpha: `#rrggbb` and `#rgb` are 100. A shadow's colour carries its strength. */
export function colorStrength(color: string): number {
  const alpha = /^#[0-9a-f]{6}([0-9a-f]{2})$/i.exec(color)?.[1];
  return alpha ? Math.round((parseInt(alpha, 16) / 255) * 100) : 100;
}

/** The same colour with another strength (0–100): `#rrggbb` for 100, `#rrggbbaa` below it. Anything that is not a hex colour is returned as it is. */
export function withColorStrength(color: string, percent: number): string {
  const solid = /^#([0-9a-f]{3})$/i.test(color) ? `#${[...color.slice(1)].map((digit) => digit + digit).join('')}` : /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(color) ? color.slice(0, 7) : null;
  if (solid === null) return color;
  const strength = clampNumber(percent, 0, 100, 100);
  if (strength >= 100) return solid.toLowerCase();
  return `${solid}${Math.round((strength / 100) * 255).toString(16).padStart(2, '0')}`.toLowerCase();
}

/** The preview canvas's pixel budget: sharp on the screen, inside what browsers allow for one canvas. */
export const MAX_PREVIEW_PIXELS = 16_000_000;
export const MAX_PREVIEW_SIDE = 8192;

/**
 * Device pixels per canvas unit for the preview's backing store: the on-screen scale times the screen's
 * pixel ratio, lowered until the backing store fits `MAX_PREVIEW_PIXELS` and `MAX_PREVIEW_SIDE`.
 */
export function previewScale(size: Size, viewScale: number, pixelRatio: number): number {
  const wanted = clampNumber(viewScale, 0.01, 8, 1) * clampNumber(pixelRatio, 0.5, 4, 1);
  const width = Math.max(1, size.width);
  const height = Math.max(1, size.height);
  return Math.min(wanted, Math.sqrt(MAX_PREVIEW_PIXELS / (width * height)), MAX_PREVIEW_SIDE / Math.max(width, height));
}

/** Layers that are drawn: the visible ones, bottom to top. */
export function drawableLayers(doc: Doc): PhotoLayer[] {
  return doc.layers.filter((layer) => !layer.hidden);
}

/** A sentence for the canvas's accessible name. */
export function describeCollage(doc: Doc): string {
  const count = doc.layers.length;
  return `Collage canvas, ${doc.size.width} by ${doc.size.height} pixels, ${count === 0 ? 'no photos yet' : `${count} ${plural(count, 'photo', 'photos')}`}.`;
}

// ---------------------------------------------------------------------------------------------
// The editor state, and the rules that keep pictures in memory only while something can use them
// ---------------------------------------------------------------------------------------------

/** The pictures a document uses. */
export function docPhotoIds(doc: Doc): Set<string> {
  return new Set(doc.layers.map((layer) => layer.photoId));
}

/** Every picture the document, any undo step or any redo step uses. A picture may be released only when it is not in this set. */
export function usedPhotoIds(history: History<Doc>): Set<string> {
  const used = docPhotoIds(history.present);
  for (const doc of history.past) for (const id of docPhotoIds(doc)) used.add(id);
  for (const doc of history.future) for (const id of docPhotoIds(doc)) used.add(id);
  return used;
}

/**
 * Drops the oldest undo steps (then the furthest redo steps) until the history needs at most
 * `maxPictures` pictures. `dropped` is how many steps went, for the message to the user.
 */
export function pruneHistoryForPhotos(history: History<Doc>, maxPictures = MAX_PICTURES): { history: History<Doc>; dropped: number } {
  let current = history;
  let dropped = 0;
  while (usedPhotoIds(current).size > maxPictures && current.past.length > 0) {
    current = { ...current, past: current.past.slice(1) };
    dropped += 1;
  }
  while (usedPhotoIds(current).size > maxPictures && current.future.length > 0) {
    current = { ...current, future: current.future.slice(0, -1) };
    dropped += 1;
  }
  return dropped === 0 ? { history, dropped } : { history: current, dropped };
}

/**
 * Everything the editor remembers between edits. `cleared` counts undo steps dropped to free memory.
 * `picturesSeen` is the highest picture number any edit has used: a picture newer than that may belong to
 * an edit that has not been rendered yet, so it must not be released (see PictureStore.retainOnly).
 */
export interface EditorState {
  history: History<Doc>;
  selection: string[];
  cleared: number;
  picturesSeen: number;
}

export function createEditor(doc: Doc = createDocument()): EditorState {
  return { history: createHistory(doc), selection: [], cleared: 0, picturesSeen: 0 };
}

/** Records an edit (a run with the same `key` is one undo step) and drops selected ids that no longer exist. */
export function editDocument(editor: EditorState, change: (doc: Doc) => Doc, key: string | null = null): EditorState {
  const history = commit(editor.history, change(editor.history.present), key);
  if (history === editor.history) return editor;
  return { ...editor, history, selection: normalizeSelection(history.present, editor.selection) };
}

/** The next edit starts a new undo step even if it has the same key (a drag ended, a field lost focus). */
export function endEditRun(editor: EditorState): EditorState {
  const history = breakCoalescing(editor.history);
  return history === editor.history ? editor : { ...editor, history };
}

export function undoEditor(editor: EditorState): EditorState {
  const history = undo(editor.history);
  return history === editor.history ? editor : { ...editor, history, selection: normalizeSelection(history.present, editor.selection) };
}

export function redoEditor(editor: EditorState): EditorState {
  const history = redo(editor.history);
  return history === editor.history ? editor : { ...editor, history, selection: normalizeSelection(history.present, editor.selection) };
}

/**
 * Adds a photo as one undo step and selects it. At the photo cap nothing is added, but the picture still
 * counts as seen, so the page can release the picture it had already kept for this photo.
 */
export function addPhotoToEditor(editor: EditorState, photo: PhotoInfo): EditorState {
  const picturesSeen = Math.max(editor.picturesSeen, pictureNumber(photo.photoId));
  const result = addPhotoLayer(editor.history.present, photo);
  if (result.id === null) return picturesSeen === editor.picturesSeen ? editor : { ...editor, picturesSeen };
  const pruned = pruneHistoryForPhotos(commit(editor.history, result.doc));
  return { history: pruned.history, selection: [result.id], cleared: editor.cleared + pruned.dropped, picturesSeen };
}
