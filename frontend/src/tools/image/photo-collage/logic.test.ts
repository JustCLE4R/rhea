import { describe, expect, it } from 'vitest';
import { commit, createHistory, undo } from '@/lib/editor-history';
import type { Side } from './crop';
import { frameBounds, frameCorners, isAxisAligned, toCanvas, type Box, type Corner, type Point } from './geometry';
import {
  FALLBACK_FILE_NAME,
  HEIC_MESSAGE,
  MAX_FILE_BYTES,
  MAX_FRAME,
  MAX_PHOTOS,
  MAX_PICTURES,
  MAX_PREVIEW_PIXELS,
  MAX_PREVIEW_SIDE,
  MIN_FRAME,
  PHOTO_FILE_RULES,
  SIZE_PRESETS,
  WORKING_SIDE,
  addPhotoLayer,
  addPhotoToEditor,
  alignLayers,
  classifyPhotoFile,
  colorStrength,
  createDocument,
  createEditor,
  decodeProblem,
  deleteLayers,
  describeCollage,
  distributeLayers,
  docPhotoIds,
  drawableLayers,
  duplicateLayers,
  editDocument,
  effectLengths,
  endEditRun,
  exportFileName,
  fillCanvas,
  findLayer,
  fitEverything,
  flipLayer,
  frameWidthLimits,
  hitTest,
  marqueeSelect,
  movableIds,
  nextLayerId,
  normalizeSelection,
  nudgeLayers,
  panLayerCrop,
  photoNameFromFile,
  pictureId,
  pictureNumber,
  pictureSizeProblem,
  previewScale,
  pruneHistoryForPhotos,
  redoEditor,
  replaceLayer,
  resetLayerCrop,
  resizeLayer,
  rotateLayer,
  sanitizeBackground,
  sanitizeLayer,
  scaleLayerFromCorner,
  selectionAfterDelete,
  selectionBounds,
  setCustomSize,
  setLayerAspect,
  setLayerCropRect,
  setSizePreset,
  snapMove,
  snapScaleLayer,
  snapTrimLayer,
  stackLayers,
  summariseImport,
  swapOrientation,
  toggleSelection,
  translateLayers,
  trimExtentAt,
  trimLayer,
  undoEditor,
  updateBackground,
  updateLayer,
  updateLayers,
  usedPhotoIds,
  withColorStrength,
  workingSize,
  zoomLayerCrop,
  type Doc,
  type PhotoInfo,
  type PhotoLayer,
} from './logic';

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const photo = (n: number, width = 2000, height = 1000): PhotoInfo => ({ photoId: `p${n}`, name: `photo ${n}.jpg`, width, height });

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}

function docOf(count: number, width = 2000, height = 1000): Doc {
  let doc = createDocument();
  for (let index = 1; index <= count; index += 1) doc = addPhotoLayer(doc, photo(index, width, height)).doc;
  return doc;
}

const layerOf = (doc: Doc, id: string): PhotoLayer => must(findLayer(doc, id));
const ids = (doc: Doc) => doc.layers.map((layer) => layer.id);

/** A layer of a known size: a 2000 × 1000 picture shown whole in a frame 400 wide (so 200 high), at the canvas centre. */
function plainLayer(overrides: Partial<PhotoLayer> = {}): PhotoLayer {
  const source = { width: 2000, height: 1000 };
  return sanitizeLayer({ id: 'l1', photoId: 'p1', name: 'one', source, crop: { x: 0, y: 0, width: 2000, height: 1000 }, width: 400 }, overrides);
}

function expectAspectInvariant(layer: PhotoLayer): void {
  const drift = Math.abs(layer.height * layer.crop.width - layer.width * layer.crop.height);
  expect(drift).toBeLessThanOrEqual(1e-6 * layer.width * layer.crop.height);
  expect(layer.crop.x).toBeGreaterThanOrEqual(-1e-9);
  expect(layer.crop.y).toBeGreaterThanOrEqual(-1e-9);
  expect(layer.crop.x + layer.crop.width).toBeLessThanOrEqual(layer.source.width + 1e-6);
  expect(layer.crop.y + layer.crop.height).toBeLessThanOrEqual(layer.source.height + 1e-6);
  expect(layer.width).toBeGreaterThanOrEqual(MIN_FRAME - 1e-6);
  expect(layer.height).toBeGreaterThanOrEqual(MIN_FRAME - 1e-6);
  // A crop more than 1024 times wider than high cannot keep both sides in range; the small side wins there.
  const aspect = layer.crop.width / layer.crop.height;
  if (aspect <= 1024 && aspect >= 1 / 1024) {
    expect(layer.width).toBeLessThanOrEqual(MAX_FRAME + 1e-6);
    expect(layer.height).toBeLessThanOrEqual(MAX_FRAME + 1e-6);
  }
}

const bytes = (...values: number[]): number[] => values;
const text = (value: string): number[] => Array.from(value, (char) => char.charCodeAt(0));
const be32 = (value: number): number[] => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const le16 = (value: number): number[] => [value & 255, (value >>> 8) & 255];
const pad = (values: number[], length = 64): Uint8Array => Uint8Array.from([...values, ...new Array<number>(Math.max(0, length - values.length)).fill(0)]);

const pngHead = (width: number, height: number) => pad([0x89, ...text('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...text('IHDR'), ...be32(width), ...be32(height)]);
const jpegHead = (width: number, height: number) => pad(bytes(0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3));
const gifHead = (width: number, height: number) => pad([...text('GIF89a'), ...le16(width), ...le16(height)]);
const webpHead = (width: number, height: number) => pad([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, (width - 1) & 255, ((width - 1) >> 8) & 255, 0, (height - 1) & 255, ((height - 1) >> 8) & 255, 0]);
function isoHead(brand: string, size?: { width: number; height: number }): Uint8Array {
  const ftyp = [0, 0, 0, 24, ...text('ftyp'), ...text(brand), 0, 0, 0, 0, ...text('mif1'), ...text(brand)];
  const ispe = size ? [0, 0, 0, 20, ...text('ispe'), 0, 0, 0, 0, ...be32(size.width), ...be32(size.height)] : [];
  return pad([...ftyp, ...ispe]);
}

// ---------------------------------------------------------------------------------------------
// Sanitizing: no input can make an invalid layer
// ---------------------------------------------------------------------------------------------

describe('sanitizeLayer', () => {
  it('derives the frame height from the width and the crop', () => {
    const layer = plainLayer();
    expect(layer.width).toBe(400);
    expect(layer.height).toBe(200);
    expectAspectInvariant(layer);
  });

  it('turns junk into a valid layer', () => {
    const junk = sanitizeLayer(
      {},
      {
        id: 7 as never,
        photoId: null as never,
        name: 42 as never,
        source: 'big' as never,
        crop: 'all of it' as never,
        x: Number.NaN,
        y: '5' as never,
        width: Number.POSITIVE_INFINITY,
        rotation: Number.NaN,
        shape: 'star' as never,
        radius: -3,
        border: null as never,
        shadow: 12 as never,
        opacity: 900,
        flipX: 'yes' as never,
        hidden: 1 as never,
        locked: 'no' as never,
      },
    );
    expect(junk.id).toBe('l0');
    expect(junk.photoId).toBe('');
    expect(junk.name).toBe('Photo');
    expect(junk.source).toEqual({ width: 1, height: 1 });
    expect(junk.x).toBe(0);
    expect(junk.y).toBe(0);
    expect(junk.rotation).toBe(0);
    expect(junk.shape).toBe('rectangle');
    expect(junk.radius).toBe(0);
    expect(junk.opacity).toBe(100);
    expect(junk.flipX).toBe(false);
    expect(junk.hidden).toBe(false);
    expect(junk.locked).toBe(false);
    expect(junk.border.width).toBe(0);
    expect(junk.shadow.enabled).toBe(false);
    expectAspectInvariant(junk);
  });

  it('keeps the current value when a patch holds a bad number', () => {
    const layer = plainLayer({ x: 30, y: -20, rotation: 15, opacity: 80 });
    const next = sanitizeLayer(layer, { x: Number.NaN, rotation: Number.POSITIVE_INFINITY, opacity: undefined, width: Number.NaN });
    expect(next).toEqual(layer);
  });

  it('keeps the current border and shadow when a patch holds a bad one', () => {
    const layer = plainLayer({ border: { width: 6, color: '#ff0000' }, shadow: { enabled: true, color: '#00000080', blur: 10, offsetX: 2, offsetY: 3 } });
    const next = sanitizeLayer(layer, { border: { width: 'wide' as never, color: 'red' }, shadow: { enabled: 'on' as never, color: 3 as never, blur: -4, offsetX: 5000, offsetY: Number.NaN } });
    expect(next.border).toEqual({ width: 6, color: '#ff0000' });
    expect(next.shadow).toEqual({ enabled: true, color: '#00000080', blur: 0, offsetX: 1000, offsetY: 3 });
  });

  it('clamps rotation into -180…180 without -0', () => {
    expect(plainLayer({ rotation: 190 }).rotation).toBe(-170);
    expect(plainLayer({ rotation: -190 }).rotation).toBe(170);
    expect(plainLayer({ rotation: 360 }).rotation).toBe(0);
    expect(Object.is(plainLayer({ rotation: -360 }).rotation, -0)).toBe(false);
  });

  it('clamps position, border, radius, shadow and opacity', () => {
    const layer = plainLayer({ x: 99999, y: -99999, radius: 99999, opacity: -5, border: { width: 9999, color: '#fff' }, shadow: { enabled: true, color: '#000', blur: 9999, offsetX: -9999, offsetY: 9999 } });
    expect(layer.x).toBe(8192);
    expect(layer.y).toBe(-8192);
    expect(layer.radius).toBe(5000);
    expect(layer.opacity).toBe(0);
    expect(layer.border.width).toBe(200);
    expect(layer.shadow).toMatchObject({ blur: 300, offsetX: -1000, offsetY: 1000 });
  });

  it('forces the crop inside the picture and the frame inside the size limits', () => {
    const layer = plainLayer({ crop: { x: 1900, y: -5, width: 5000, height: 4 }, width: 5 });
    expect(layer.crop).toEqual({ x: 0, y: 0, width: 2000, height: 8 });
    // A crop 250 times wider than high needs a frame at least 16 × 250 wide.
    expect(layer.width).toBe(4000);
    expect(layer.height).toBe(16);
    expectAspectInvariant(layer);
    expect(plainLayer({ width: 999999 }).width).toBe(MAX_FRAME);
  });

  it('computes the width limits from the crop', () => {
    expect(frameWidthLimits({ x: 0, y: 0, width: 100, height: 100 })).toEqual({ min: 16, max: 16384 });
    expect(frameWidthLimits({ x: 0, y: 0, width: 200, height: 100 })).toEqual({ min: 32, max: 16384 });
    expect(frameWidthLimits({ x: 0, y: 0, width: 100, height: 200 })).toEqual({ min: 16, max: 8192 });
  });

  it('cleans the name', () => {
    expect(plainLayer({ name: '   holiday    photo \n 3 ' }).name).toBe('holiday photo 3');
    expect(plainLayer({ name: 'x'.repeat(200) }).name).toHaveLength(80);
    expect(plainLayer({ name: '   ' }).name).toBe('Photo');
  });

  it('rounds the position and width to a thousandth', () => {
    const layer = plainLayer({ x: 1.23456, y: 2.3456, width: 400.123456 });
    expect(layer.x).toBe(1.235);
    expect(layer.y).toBe(2.346);
    expect(layer.width).toBe(400.123);
  });
});

describe('background', () => {
  it('sanitizes each kind and keeps the fallback for junk', () => {
    const solid = { kind: 'solid', color: '#ffffff' } as const;
    expect(sanitizeBackground({ kind: 'solid', color: 'blue' }, solid)).toEqual(solid);
    expect(sanitizeBackground({ kind: 'solid', color: '#ABC' }, solid)).toEqual({ kind: 'solid', color: '#abc' });
    expect(sanitizeBackground({ kind: 'transparent' }, solid)).toEqual({ kind: 'transparent' });
    expect(sanitizeBackground({ kind: 'gradient', from: '#000000', to: '#ffffff', angle: 999 }, solid)).toEqual({ kind: 'gradient', from: '#000000', to: '#ffffff', angle: 360 });
    expect(sanitizeBackground({ kind: 'picture' }, solid)).toBe(solid);
    expect(sanitizeBackground(null, solid)).toBe(solid);
    expect(sanitizeBackground('red', solid)).toBe(solid);
  });

  it('updates the background and keeps the same document when nothing changes', () => {
    const doc = createDocument();
    expect(updateBackground(doc, { kind: 'solid', color: '#ffffff' })).toBe(doc);
    expect(updateBackground(doc, { kind: 'transparent' }).background).toEqual({ kind: 'transparent' });
    expect(updateBackground(doc, { kind: 'gradient', from: '#111', to: '#222', angle: 45 }).background).toMatchObject({ kind: 'gradient', angle: 45 });
  });
});

// ---------------------------------------------------------------------------------------------
// Layer operations
// ---------------------------------------------------------------------------------------------

describe('adding photos', () => {
  it('starts with a blank square canvas', () => {
    const doc = createDocument();
    expect(doc.layers).toEqual([]);
    expect(doc.size).toEqual({ preset: 'square', width: 1080, height: 1080 });
    expect(doc.background).toEqual({ kind: 'solid', color: '#ffffff' });
  });

  it('centres the first photo, fitted inside 60% of the canvas', () => {
    const { doc, id } = addPhotoLayer(createDocument(), photo(1));
    expect(id).toBe('l1');
    const layer = layerOf(doc, 'l1');
    expect(layer.x).toBe(0);
    expect(layer.y).toBe(0);
    expect(layer.width).toBe(648);
    expect(layer.height).toBe(324);
    expect(layer.crop).toEqual({ x: 0, y: 0, width: 2000, height: 1000 });
    expect(layer.source).toEqual({ width: 2000, height: 1000 });
    expect(layer.photoId).toBe('p1');
    expect(layer.name).toBe('photo 1.jpg');
    expectAspectInvariant(layer);
  });

  it('never enlarges a small photo', () => {
    const layer = layerOf(addPhotoLayer(createDocument(), photo(1, 300, 200)).doc, 'l1');
    expect(layer.width).toBe(300);
    expect(layer.height).toBe(200);
  });

  it('fits a tall photo by its height', () => {
    const layer = layerOf(addPhotoLayer(createDocument(), photo(1, 500, 2000)).doc, 'l1');
    expect(layer.height).toBe(648);
    expect(layer.width).toBe(162);
  });

  it('fits inside the canvas it is added to', () => {
    const story = setSizePreset(createDocument(), 'story');
    const layer = layerOf(addPhotoLayer(story, photo(1, 2000, 1000)).doc, 'l1');
    expect(layer.width).toBe(648);
    const banner = setSizePreset(createDocument(), 'banner');
    expect(layerOf(addPhotoLayer(banner, photo(1, 2000, 1000)).doc, 'l1').height).toBe(300);
  });

  it('offsets each new photo a little, and starts the cascade over after six', () => {
    const doc = docOf(7);
    expect(doc.layers.map((layer) => layer.x)).toEqual([0, 24, 48, 72, 96, 120, 0]);
    expect(doc.layers.map((layer) => layer.y)).toEqual([0, 24, 48, 72, 96, 120, 0]);
  });

  it('numbers layers after the highest id, even after a delete', () => {
    let doc = docOf(2);
    expect(nextLayerId(doc.layers)).toBe('l3');
    doc = deleteLayers(doc, ['l1']);
    expect(addPhotoLayer(doc, photo(9)).id).toBe('l3');
    expect(nextLayerId([])).toBe('l1');
  });

  it('stops at the photo cap and for an empty picture, returning the same document', () => {
    const full = docOf(MAX_PHOTOS);
    const refused = addPhotoLayer(full, photo(99));
    expect(refused.id).toBeNull();
    expect(refused.doc).toBe(full);
    const doc = createDocument();
    expect(addPhotoLayer(doc, photo(1, 0, 100)).id).toBeNull();
    expect(addPhotoLayer(doc, photo(1, 100, Number.NaN)).id).toBeNull();
  });
});

describe('duplicate, delete, stack', () => {
  it('copies a layer just above itself, sharing the picture and moving it a little', () => {
    const doc = docOf(3);
    const result = duplicateLayers(doc, ['l2']);
    expect(result.ids).toEqual(['l4']);
    expect(ids(result.doc)).toEqual(['l1', 'l2', 'l4', 'l3']);
    const copy = layerOf(result.doc, 'l4');
    const original = layerOf(result.doc, 'l2');
    expect(copy.photoId).toBe(original.photoId);
    expect(copy.x).toBe(original.x + 24);
    expect(copy.y).toBe(original.y + 24);
    expect(copy.width).toBe(original.width);
    expect(docPhotoIds(result.doc).size).toBe(3);
  });

  it('copies several layers at once, each above its original', () => {
    const result = duplicateLayers(docOf(3), ['l1', 'l3']);
    expect(result.ids).toEqual(['l4', 'l5']);
    expect(ids(result.doc)).toEqual(['l1', 'l4', 'l2', 'l3', 'l5']);
  });

  it('copies nothing for unknown or no ids, and stops at the cap', () => {
    const doc = docOf(2);
    expect(duplicateLayers(doc, [])).toEqual({ doc, ids: [] });
    expect(duplicateLayers(doc, ['nope']).doc).toBe(doc);
    const nearlyFull = docOf(MAX_PHOTOS - 1);
    const result = duplicateLayers(nearlyFull, ['l1', 'l2', 'l3']);
    expect(result.ids).toHaveLength(1);
    expect(result.doc.layers).toHaveLength(MAX_PHOTOS);
    expect(duplicateLayers(docOf(MAX_PHOTOS), ['l1']).ids).toEqual([]);
  });

  it('deletes layers, and leaves the document alone for unknown ids', () => {
    const doc = docOf(4);
    expect(ids(deleteLayers(doc, ['l2', 'l4']))).toEqual(['l1', 'l3']);
    expect(deleteLayers(doc, ['nope'])).toBe(doc);
    expect(deleteLayers(doc, [])).toBe(doc);
    expect(deleteLayers(createDocument(), ['l1']).layers).toEqual([]);
  });

  it('selects the neighbour after a delete: the one above, else below, else nothing', () => {
    const doc = docOf(4);
    expect(selectionAfterDelete(doc, ['l2'])).toEqual(['l3']);
    expect(selectionAfterDelete(doc, ['l4'])).toEqual(['l3']);
    expect(selectionAfterDelete(doc, ['l1', 'l2'])).toEqual(['l3']);
    expect(selectionAfterDelete(doc, ['l3', 'l4'])).toEqual(['l2']);
    expect(selectionAfterDelete(doc, ['l1', 'l2', 'l3', 'l4'])).toEqual([]);
    expect(selectionAfterDelete(doc, ['nope'])).toEqual([]);
    expect(selectionAfterDelete(createDocument(), ['l1'])).toEqual([]);
  });

  it('stacks one layer forward, backward, to the front and to the back', () => {
    const doc = docOf(4);
    expect(ids(stackLayers(doc, ['l2'], 'forward'))).toEqual(['l1', 'l3', 'l2', 'l4']);
    expect(ids(stackLayers(doc, ['l3'], 'backward'))).toEqual(['l1', 'l3', 'l2', 'l4']);
    expect(ids(stackLayers(doc, ['l2'], 'front'))).toEqual(['l1', 'l3', 'l4', 'l2']);
    expect(ids(stackLayers(doc, ['l3'], 'back'))).toEqual(['l3', 'l1', 'l2', 'l4']);
  });

  it('returns the same document when a layer cannot move further', () => {
    const doc = docOf(3);
    expect(stackLayers(doc, ['l3'], 'forward')).toBe(doc);
    expect(stackLayers(doc, ['l3'], 'front')).toBe(doc);
    expect(stackLayers(doc, ['l1'], 'backward')).toBe(doc);
    expect(stackLayers(doc, ['l1'], 'back')).toBe(doc);
    expect(stackLayers(doc, ['nope'], 'front')).toBe(doc);
    expect(stackLayers(doc, [], 'front')).toBe(doc);
  });

  it('stacks several layers together and keeps their order among themselves', () => {
    const doc = docOf(4);
    expect(ids(stackLayers(doc, ['l1', 'l2'], 'forward'))).toEqual(['l3', 'l1', 'l2', 'l4']);
    expect(ids(stackLayers(doc, ['l2', 'l4'], 'backward'))).toEqual(['l2', 'l1', 'l4', 'l3']);
    expect(ids(stackLayers(doc, ['l1', 'l3'], 'front'))).toEqual(['l2', 'l4', 'l1', 'l3']);
    expect(ids(stackLayers(doc, ['l2', 'l4'], 'back'))).toEqual(['l2', 'l4', 'l1', 'l3']);
    expect(stackLayers(doc, ['l3', 'l4'], 'forward')).toBe(doc);
    expect(stackLayers(doc, ['l1', 'l2'], 'backward')).toBe(doc);
  });
});

describe('updating layers', () => {
  it('applies a patch and keeps the same document when nothing changes', () => {
    const doc = docOf(2);
    expect(layerOf(updateLayer(doc, 'l1', { opacity: 50 }), 'l1').opacity).toBe(50);
    expect(updateLayer(doc, 'l1', { opacity: 100 })).toBe(doc);
    expect(updateLayer(doc, 'nope', { opacity: 5 })).toBe(doc);
    expect(updateLayer(doc, 'l1', { x: Number.NaN })).toBe(doc);
  });

  it('never lets a patch change the id or break the frame', () => {
    const doc = docOf(1);
    const next = updateLayer(doc, 'l1', { id: 'other', width: -10 });
    expect(ids(next)).toEqual(['l1']);
    expectAspectInvariant(layerOf(next, 'l1'));
  });

  it('applies one patch to several layers (hide, lock)', () => {
    const doc = docOf(3);
    const hidden = updateLayers(doc, ['l1', 'l3'], { hidden: true });
    expect(hidden.layers.map((layer) => layer.hidden)).toEqual([true, false, true]);
    expect(drawableLayers(hidden).map((layer) => layer.id)).toEqual(['l2']);
    expect(updateLayers(doc, [], { hidden: true })).toBe(doc);
    expect(updateLayers(doc, ['nope'], { locked: true })).toBe(doc);
  });

  it('replaces a layer with a changed copy and rechecks it', () => {
    const doc = docOf(1);
    const changed = replaceLayer(doc, { ...layerOf(doc, 'l1'), x: 10, height: 99999 });
    expect(layerOf(changed, 'l1').x).toBe(10);
    expectAspectInvariant(layerOf(changed, 'l1'));
    expect(replaceLayer(doc, layerOf(doc, 'l1'))).toBe(doc);
    expect(replaceLayer(doc, plainLayer({ id: 'unknown' }))).toBe(doc);
  });

  it('finds unlocked layers for moving', () => {
    const doc = updateLayer(docOf(3), 'l2', { locked: true });
    expect(movableIds(doc, ['l1', 'l2', 'l3', 'nope'])).toEqual(['l1', 'l3']);
    expect(movableIds(doc, [])).toEqual([]);
  });

  it('translates layers from where they started, and nudges only unlocked ones', () => {
    const doc = updateLayer(docOf(2), 'l2', { locked: true });
    const moved = translateLayers(doc, [{ id: 'l1', x: 100, y: 50 }], 7, -3);
    expect(layerOf(moved, 'l1')).toMatchObject({ x: 107, y: 47 });
    expect(translateLayers(doc, [{ id: 'l1', x: 0, y: 0 }], Number.NaN, 1)).toBe(doc);
    const nudged = nudgeLayers(doc, ['l1', 'l2'], 10, 0);
    expect(layerOf(nudged, 'l1').x).toBe(10);
    expect(layerOf(nudged, 'l2').x).toBe(layerOf(doc, 'l2').x);
    expect(nudgeLayers(doc, ['l2'], 10, 0)).toBe(doc);
    expect(nudgeLayers(doc, [], 10, 0)).toBe(doc);
  });
});

// ---------------------------------------------------------------------------------------------
// Transforms and the aspect invariant
// ---------------------------------------------------------------------------------------------

describe('resizing', () => {
  it('sets the width and the height follows', () => {
    const next = resizeLayer(plainLayer({ x: 30, y: 40 }), { width: 800 });
    expect(next).toMatchObject({ width: 800, height: 400, x: 30, y: 40 });
  });

  it('sets the height and the width follows, so the photo is never stretched', () => {
    const next = resizeLayer(plainLayer(), { height: 100 });
    expect(next).toMatchObject({ width: 200, height: 100 });
    expectAspectInvariant(next);
  });

  it('prefers the width when both are given, and ignores bad numbers', () => {
    expect(resizeLayer(plainLayer(), { width: 600, height: 10 }).width).toBe(600);
    const layer = plainLayer();
    expect(resizeLayer(layer, {})).toBe(layer);
    expect(resizeLayer(layer, { width: Number.NaN })).toBe(layer);
    expect(resizeLayer(layer, { width: Number.NaN, height: 100 }).width).toBe(200);
  });

  it('stops at the smallest frame', () => {
    const next = resizeLayer(plainLayer(), { width: 1 });
    // A 2:1 photo needs at least 32 across for 16 high.
    expect(next.width).toBe(32);
    expect(next.height).toBe(16);
  });
});

describe('scaling from a corner', () => {
  it('scales in proportion and keeps the opposite corner', () => {
    const layer = plainLayer();
    const next = scaleLayerFromCorner(layer, 'se', { x: 400, y: 200 });
    expect(next.width).toBeCloseTo(600, 6);
    expect(next.height).toBeCloseTo(300, 6);
    expect(next.x).toBeCloseTo(100, 6);
    expect(next.y).toBeCloseTo(50, 6);
    expectAspectInvariant(next);
  });

  it('keeps the opposite corner of a rotated photo where it was', () => {
    const layer = plainLayer({ rotation: 30, x: 20, y: -10 });
    const before = frameCorners(layer)[0];
    const dragged = must(frameCorners(layer)[2]);
    const next = scaleLayerFromCorner(layer, 'se', { x: dragged.x * 1.3, y: dragged.y * 1.3 });
    const after = frameCorners(next)[0];
    expect(after?.x).toBeCloseTo(before?.x ?? 0, 2);
    expect(after?.y).toBeCloseTo(before?.y ?? 0, 2);
    expect(next.rotation).toBe(30);
    expectAspectInvariant(next);
  });

  it('scales about the centre with Alt', () => {
    const next = scaleLayerFromCorner(plainLayer({ x: 10, y: 20 }), 'se', { x: 10 + 400, y: 20 + 200 }, true);
    expect(next).toMatchObject({ x: 10, y: 20 });
    expect(next.width).toBeCloseTo(800, 6);
    expectAspectInvariant(next);
  });

  it('stops at the smallest and largest frame', () => {
    const layer = plainLayer();
    expect(scaleLayerFromCorner(layer, 'se', { x: -9999, y: -9999 }).width).toBe(32);
    expect(scaleLayerFromCorner(layer, 'se', { x: 1e9, y: 1e9 }).width).toBe(MAX_FRAME);
    expect(scaleLayerFromCorner(layer, 'se', { x: Number.NaN, y: 0 })).toEqual(layer);
  });
});

describe('trimming a side', () => {
  it('trims the right side: the frame and the crop shrink together, the left side stays', () => {
    const layer = plainLayer();
    const next = trimLayer(layer, 'right', 300);
    expect(next.width).toBe(300);
    expect(next.height).toBe(200);
    expect(next.crop).toEqual({ x: 0, y: 0, width: 1500, height: 1000 });
    expect(next.x).toBe(-50);
    expect(next.y).toBe(0);
    expectAspectInvariant(next);
  });

  it('trims the left side: the right side stays, and the crop keeps its right edge', () => {
    const next = trimLayer(plainLayer(), 'left', 300);
    expect(next.crop).toEqual({ x: 500, y: 0, width: 1500, height: 1000 });
    expect(next.x).toBe(50);
    expectAspectInvariant(next);
  });

  it('trims the top and the bottom', () => {
    const bottom = trimLayer(plainLayer(), 'bottom', 100);
    expect(bottom).toMatchObject({ width: 400, height: 100, x: 0, y: -50 });
    expect(bottom.crop).toEqual({ x: 0, y: 0, width: 2000, height: 500 });
    const top = trimLayer(plainLayer(), 'top', 100);
    expect(top).toMatchObject({ width: 400, height: 100, y: 50 });
    expect(top.crop).toEqual({ x: 0, y: 500, width: 2000, height: 500 });
    expectAspectInvariant(bottom);
    expectAspectInvariant(top);
  });

  it('keeps the opposite edge still on a rotated photo', () => {
    const layer = plainLayer({ rotation: 90 });
    const next = trimLayer(layer, 'right', 300);
    // Turned 90° clockwise, the left edge points up: it stays at y = -200 while the centre moves up.
    expect(next.x).toBeCloseTo(0, 6);
    expect(next.y).toBeCloseTo(-50, 6);
    const [topLeft] = frameCorners(layer);
    const [newTopLeft] = frameCorners(next);
    expect(newTopLeft?.x).toBeCloseTo(topLeft?.x ?? 0, 6);
    expect(newTopLeft?.y).toBeCloseTo(topLeft?.y ?? 0, 6);
  });

  it('restores what it trimmed when dragged back out', () => {
    const layer = plainLayer();
    const trimmed = trimLayer(layer, 'right', 250);
    expect(trimLayer(trimmed, 'right', 400)).toEqual(layer);
  });

  it('stops at the photo’s own edge', () => {
    const layer = plainLayer();
    expect(trimLayer(layer, 'right', 900)).toEqual(layer);
    expect(trimLayer(layer, 'top', 900)).toEqual(layer);
    const trimmed = trimLayer(layer, 'left', 200);
    // Pulling the left edge further out than the photo allows gives back the whole photo, not more.
    expect(trimLayer(trimmed, 'left', 9999).crop).toEqual(layer.crop);
  });

  it('stops at the smallest frame', () => {
    const next = trimLayer(plainLayer(), 'bottom', 1);
    expect(next.height).toBe(16);
    expect(next.crop.height).toBe(80);
    expectAspectInvariant(next);
  });

  it('trims the side the user sees, also on a flipped photo', () => {
    const next = trimLayer(plainLayer({ flipX: true }), 'right', 300);
    // Flipped, the visible right side is the photo's left side.
    expect(next.crop).toEqual({ x: 500, y: 0, width: 1500, height: 1000 });
    expect(next.x).toBe(-50);
    expectAspectInvariant(next);
  });

  it('ignores a bad size', () => {
    const layer = plainLayer();
    expect(trimLayer(layer, 'right', Number.NaN)).toEqual(layer);
  });
});

describe('rotating and flipping', () => {
  it('rotates about the centre and normalises the angle', () => {
    const layer = plainLayer({ x: 5, y: 6 });
    expect(rotateLayer(layer, 45)).toMatchObject({ rotation: 45, x: 5, y: 6 });
    expect(rotateLayer(layer, 190).rotation).toBe(-170);
    expect(rotateLayer(layer, Number.NaN)).toBe(layer);
  });

  it('snaps to 15 degrees with Shift', () => {
    const layer = plainLayer();
    expect(rotateLayer(layer, 7, true).rotation).toBe(0);
    expect(rotateLayer(layer, 8, true).rotation).toBe(15);
    expect(rotateLayer(layer, 44, true).rotation).toBe(45);
    expect(rotateLayer(layer, -100, true).rotation).toBe(-105);
  });

  it('flips on each axis, and flipping twice restores the layer', () => {
    const layer = plainLayer();
    expect(flipLayer(layer, 'horizontal')).toMatchObject({ flipX: true, flipY: false });
    expect(flipLayer(layer, 'vertical')).toMatchObject({ flipX: false, flipY: true });
    expect(flipLayer(flipLayer(layer, 'horizontal'), 'horizontal')).toEqual(layer);
  });
});

describe('the aspect invariant', () => {
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('holds after every operation, in any order, with wild numbers', () => {
    const sizes = [
      { width: 2000, height: 1000 },
      { width: 640, height: 1280 },
      { width: 40, height: 30 },
      { width: 2560, height: 2560 },
    ];
    for (const [seedIndex, size] of sizes.entries()) {
      const next = random(1234 + seedIndex);
      const between = (min: number, max: number) => min + next() * (max - min);
      let doc = createDocument();
      for (let index = 1; index <= 3; index += 1) doc = addPhotoLayer(doc, { photoId: `p${index}`, name: 'p', ...size }).doc;
      const pick = <T,>(items: readonly T[]): T => must(items[Math.floor(next() * items.length)]);
      const sides = ['left', 'right', 'top', 'bottom'] as const;
      const corners = ['nw', 'ne', 'se', 'sw'] as const;
      const aspects = ['free', 'original', '1:1', '4:5', '3:2', '16:9', '9:16'] as const;
      for (let step = 0; step < 500; step += 1) {
        const target = must(doc.layers[Math.floor(next() * doc.layers.length)]);
        const choice = Math.floor(next() * 17);
            let changed: PhotoLayer | null = null;
        switch (choice) {
          case 0:
            changed = resizeLayer(target, { width: between(-50, 6000) });
            break;
          case 1:
            changed = resizeLayer(target, { height: between(-50, 6000) });
            break;
          case 2:
            changed = scaleLayerFromCorner(target, pick(corners), { x: between(-3000, 3000), y: between(-3000, 3000) }, next() < 0.3);
            break;
          case 3:
            changed = trimLayer(target, pick(sides), between(-100, 5000));
            break;
          case 4:
            changed = panLayerCrop(target, between(-3000, 3000), between(-3000, 3000));
            break;
          case 5:
            changed = zoomLayerCrop(target, between(0, 20), { x: next(), y: next() });
            break;
          case 6:
            changed = setLayerAspect(target, pick(aspects));
            break;
          case 7:
            changed = resetLayerCrop(target);
            break;
          case 8:
            changed = setLayerCropRect(target, { x: between(-500, 3000), y: between(-500, 3000), width: between(-10, 4000), height: between(-10, 4000) });
            break;
          case 9:
            changed = flipLayer(target, next() < 0.5 ? 'horizontal' : 'vertical');
            break;
          case 10:
            changed = rotateLayer(target, between(-720, 720), next() < 0.5);
            break;
          case 11:
            doc = fillCanvas(doc, target.id);
            break;
          case 12:
            doc = fitEverything(doc);
            break;
          case 13:
            doc = setCustomSize(doc, between(0, 9000), between(0, 9000));
            break;
          case 14:
            doc = updateLayer(doc, target.id, { width: Number.NaN, crop: 'junk' as never, source: { width: between(-5, 100), height: Number.NaN } });
            break;
          case 15:
            doc = stackLayers(doc, [target.id], pick(['forward', 'backward', 'front', 'back'] as const));
            break;
          default:
            doc = translateLayers(doc, [{ id: target.id, x: target.x, y: target.y }], between(-9000, 9000), between(-9000, 9000));
            break;
        }
        if (changed) doc = replaceLayer(doc, changed);
        for (const layer of doc.layers) expectAspectInvariant(layer);
      }
    }
  });

  it('holds after every snapped resize, with guides only on edges that really sit on lines (D74)', () => {
    const next = random(2026);
    const between = (min: number, max: number) => min + next() * (max - min);
    const pick = <T,>(items: readonly T[]): T => must(items[Math.floor(next() * items.length)]);
    const rotations = [0, 0, 90, 180, -90, 30, -45];
    let doc = rowDoc();
    let snapped = 0;
    for (let step = 0; step < 800; step += 1) {
      const id = pick(doc.layers).id;
      const turned = updateLayer(doc, id, { rotation: pick(rotations) });
      const layer = layerOf(turned, id);
      // Wild pointers and thresholds, so a snap happens often and the limits are hit as well.
      const pointer = { x: between(-900, 900), y: between(-900, 900) };
      const threshold = between(0, 60);
      const result = next() < 0.5 ? snapScaleLayer(turned, layer, pick(CORNER_ORDER), pointer, threshold) : snapTrimLayer(turned, layer, pick(['left', 'right', 'top', 'bottom'] as const), pointer, threshold);
      expectAspectInvariant(result.layer);
      expect(result.layer.id).toBe(layer.id);
      expect(result.layer.rotation).toBe(layer.rotation);
      const bounds = frameBounds(result.layer);
      if (!isAxisAligned(layer.rotation)) {
        // A tilted photo never snaps and never draws a guide.
        expect(result.guidesX).toEqual([]);
        expect(result.guidesY).toEqual([]);
      }
      // An edge of a photo that is square to the canvas is the edge of its bounds: a guide is on one of them.
      for (const x of result.guidesX) expect([bounds.minX, bounds.maxX].some((edge) => Math.abs(edge - x) <= 0.02)).toBe(true);
      for (const y of result.guidesY) expect([bounds.minY, bounds.maxY].some((edge) => Math.abs(edge - y) <= 0.02)).toBe(true);
      snapped += result.guidesX.length + result.guidesY.length > 0 ? 1 : 0;
      doc = replaceLayer(turned, result.layer);
    }
    // The run did exercise snapping.
    expect(snapped).toBeGreaterThan(50);
  });
});

// ---------------------------------------------------------------------------------------------
// Crop
// ---------------------------------------------------------------------------------------------

describe('cropping a layer', () => {
  const zoomed = zoomLayerCrop(plainLayer(), 2);

  it('zooms the photo inside the frame without changing the frame', () => {
    expect(zoomed.crop).toEqual({ x: 500, y: 250, width: 1000, height: 500 });
    expect(zoomed).toMatchObject({ width: 400, height: 200, x: 0, y: 0 });
    expect(zoomLayerCrop(zoomed, 1).crop).toEqual({ x: 0, y: 0, width: 2000, height: 1000 });
  });

  it('pans the photo inside the frame and stops at the photo’s edges', () => {
    const panned = panLayerCrop(zoomed, 100, -50);
    expect(panned.crop).toMatchObject({ x: 600, y: 200 });
    expect(panned).toMatchObject({ width: 400, height: 200 });
    expect(panLayerCrop(zoomed, 99999, 99999).crop).toMatchObject({ x: 1000, y: 500 });
    expect(panLayerCrop(zoomed, -99999, -99999).crop).toMatchObject({ x: 0, y: 0 });
    expect(panLayerCrop(plainLayer(), 100, 100).crop).toEqual(plainLayer().crop);
  });

  it('zooms about a point in the frame', () => {
    const corner = zoomLayerCrop(plainLayer(), 2, { x: 0, y: 0 });
    expect(corner.crop).toEqual({ x: 0, y: 0, width: 1000, height: 500 });
  });

  it('applies an aspect preset: the largest such crop, in a frame of about the same area', () => {
    const layer = plainLayer();
    const square = setLayerAspect(layer, '1:1');
    expect(square.crop).toEqual({ x: 500, y: 0, width: 1000, height: 1000 });
    expect(square.width).toBeCloseTo(Math.sqrt(400 * 200), 2);
    expect(square.width * square.height).toBeCloseTo(400 * 200, 0);
    expectAspectInvariant(square);
    const back = setLayerAspect(square, 'original');
    expect(back.crop).toEqual({ x: 0, y: 0, width: 2000, height: 1000 });
    expect(back.width).toBeCloseTo(400, 2);
    expect(back.height).toBeCloseTo(200, 2);
  });

  it('leaves the layer alone for Free', () => {
    const layer = plainLayer();
    expect(setLayerAspect(layer, 'free')).toBe(layer);
  });

  it('keeps a panned crop near where it was when the shape changes', () => {
    const panned = panLayerCrop(zoomLayerCrop(plainLayer(), 2), 400, 0);
    const square = setLayerAspect(panned, '1:1');
    // The panned crop is centred on x = 1400, so the largest square (1000 wide) spans 900–1900, not the middle of the photo.
    expect(square.crop.x).toBe(900);
    const edge = setLayerAspect(panLayerCrop(zoomLayerCrop(plainLayer(), 2), 9999, 0), '1:1');
    expect(edge.crop.x).toBe(1000);
  });

  it('resets to the whole photo with the same frame area', () => {
    const cropped = setLayerAspect(zoomLayerCrop(plainLayer(), 3), '9:16');
    const reset = resetLayerCrop(cropped);
    expect(reset.crop).toEqual({ x: 0, y: 0, width: 2000, height: 1000 });
    expect(reset.width * reset.height).toBeCloseTo(cropped.width * cropped.height, 0);
    expectAspectInvariant(reset);
    expect(resetLayerCrop(reset)).toEqual(reset);
  });

  it('sets the crop box by number and keeps the scale, so the frame follows', () => {
    const layer = plainLayer();
    const next = setLayerCropRect(layer, { x: 100, width: 1000 });
    expect(next.crop).toEqual({ x: 100, y: 0, width: 1000, height: 1000 });
    // 5 photo pixels per frame pixel before, so 1000 across needs 200.
    expect(next.width).toBe(200);
    expect(next.height).toBe(200);
    expectAspectInvariant(next);
  });

  it('clamps a crop box that is out of range or not a number', () => {
    const layer = plainLayer();
    expect(setLayerCropRect(layer, { x: 5000, width: 99999 }).crop).toEqual({ x: 0, y: 0, width: 2000, height: 1000 });
    expect(setLayerCropRect(layer, { x: Number.NaN, width: Number.NaN, height: undefined })).toEqual(layer);
    expect(setLayerCropRect(layer, {}).crop).toEqual(layer.crop);
  });
});

// ---------------------------------------------------------------------------------------------
// Selection, hit testing, snapping, align, distribute
// ---------------------------------------------------------------------------------------------

/** Three photos in a row: 100 × 100 frames at x = -300, -100 and 200, on a 1000 × 1000 canvas. */
function rowDoc(): Doc {
  let doc: Doc = { ...createDocument(), size: { preset: 'custom', width: 1000, height: 1000 } };
  for (const [index, x] of [-300, -100, 200].entries()) {
    doc = addPhotoLayer(doc, { photoId: `p${index + 1}`, name: `p${index + 1}`, width: 100, height: 100 }).doc;
    doc = updateLayer(doc, `l${index + 1}`, { x, y: 0 });
  }
  return doc;
}

describe('hit testing and selection', () => {
  it('picks the topmost layer under the point', () => {
    let doc = rowDoc();
    doc = updateLayer(doc, 'l2', { x: -300 });
    expect(hitTest(doc, { x: -300, y: 0 })).toBe('l2');
    expect(hitTest(stackLayers(doc, ['l1'], 'front'), { x: -300, y: 0 })).toBe('l1');
    expect(hitTest(doc, { x: 200, y: 0 })).toBe('l3');
  });

  it('misses empty space, and finds nothing on an empty canvas', () => {
    expect(hitTest(rowDoc(), { x: 0, y: 400 })).toBeNull();
    expect(hitTest(createDocument(), { x: 0, y: 0 })).toBeNull();
    expect(hitTest(rowDoc(), { x: Number.NaN, y: 0 })).toBeNull();
  });

  it('skips hidden and locked layers, so what is below can be picked', () => {
    let doc = updateLayer(rowDoc(), 'l2', { x: -300 });
    doc = updateLayer(doc, 'l2', { locked: true });
    expect(hitTest(doc, { x: -300, y: 0 })).toBe('l1');
    doc = updateLayer(doc, 'l1', { hidden: true });
    expect(hitTest(doc, { x: -300, y: 0 })).toBeNull();
  });

  it('respects rotation', () => {
    const doc = updateLayer(docOf(1, 400, 100), 'l1', { x: 0, y: 0, rotation: 90 });
    expect(hitTest(doc, { x: 0, y: 150 })).toBe('l1');
    expect(hitTest(doc, { x: 150, y: 0 })).toBeNull();
  });

  it('respects the shape: the corner of an ellipse is empty', () => {
    const doc = updateLayer(docOf(1, 200, 100), 'l1', { x: 0, y: 0, shape: 'ellipse' });
    expect(hitTest(doc, { x: 95, y: 45 })).toBeNull();
    expect(hitTest(doc, { x: 0, y: 0 })).toBe('l1');
    const rounded = updateLayer(docOf(1, 200, 100), 'l1', { x: 0, y: 0, shape: 'rounded', radius: 40 });
    expect(hitTest(rounded, { x: 99, y: 49 })).toBeNull();
    expect(hitTest(rounded, { x: 99, y: 0 })).toBe('l1');
  });

  it('selects the layers a box touches, in either drag direction, skipping hidden and locked ones', () => {
    let doc = rowDoc();
    expect(marqueeSelect(doc, { x: -400, y: -50 }, { x: -100, y: 50 })).toEqual(['l1', 'l2']);
    expect(marqueeSelect(doc, { x: -100, y: 50 }, { x: -400, y: -50 })).toEqual(['l1', 'l2']);
    // A box that only touches an edge selects nothing.
    expect(marqueeSelect(doc, { x: -400, y: -50 }, { x: -150, y: 50 })).toEqual(['l1']);
    expect(marqueeSelect(doc, { x: 400, y: 400 }, { x: 450, y: 450 })).toEqual([]);
    doc = updateLayer(updateLayer(doc, 'l1', { locked: true }), 'l2', { hidden: true });
    expect(marqueeSelect(doc, { x: -500, y: -500 }, { x: 500, y: 500 })).toEqual(['l3']);
  });

  it('keeps only ids that exist, without repeats', () => {
    const doc = docOf(2);
    expect(normalizeSelection(doc, ['l1', 'l9', 'l1', 'l2'])).toEqual(['l1', 'l2']);
    expect(normalizeSelection(doc, [])).toEqual([]);
    expect(toggleSelection(['l1'], 'l2')).toEqual(['l1', 'l2']);
    expect(toggleSelection(['l1', 'l2'], 'l1')).toEqual(['l2']);
  });

  it('finds the box around a selection', () => {
    const doc = rowDoc();
    expect(selectionBounds(doc, ['l1', 'l3'])).toEqual({ minX: -350, minY: -50, maxX: 250, maxY: 50 });
    expect(selectionBounds(doc, [])).toBeNull();
    expect(selectionBounds(doc, ['nope'])).toBeNull();
  });
});

describe('snapping while dragging', () => {
  it('snaps a layer’s centre to the canvas centre', () => {
    const doc = updateLayer(rowDoc(), 'l1', { x: 0, y: -300 });
    const snap = snapMove(doc, ['l1'], -3, 0, 8);
    expect(snap.dx).toBe(0);
    expect(snap.guidesX).toContain(0);
  });

  it('snaps to another layer’s edge', () => {
    // l3 spans 150–250. Dragging l2 (x = -100, right edge -50) by 197 puts its right edge at 147: 3 short of l3's left edge.
    const snap = snapMove(rowDoc(), ['l2'], 197, 0, 8);
    expect(snap.dx).toBe(200);
    expect(snap.guidesX).toContain(150);
  });

  it('snaps to the canvas edge', () => {
    const doc = updateLayer(rowDoc(), 'l1', { x: -300 });
    const snap = snapMove(doc, ['l1'], -146, 0, 8);
    // The left edge would be at -496: 4 from the canvas edge at -500.
    expect(snap.dx).toBe(-150);
    expect(snap.guidesX).toContain(-500);
  });

  it('ignores hidden layers and layers that are moving', () => {
    const doc = updateLayer(rowDoc(), 'l3', { hidden: true });
    expect(snapMove(doc, ['l2'], 197, 0, 8).dx).toBe(197);
    // The layers being moved are never snap targets for themselves: l1 and l2 together sit nowhere near a line.
    const group = snapMove(rowDoc(), ['l1', 'l2'], 0, 0, 8);
    expect(group.dx).toBe(0);
    expect(group.guidesX).toEqual([]);
  });

  it('moves a group as one box', () => {
    // l1 and l2 together span -350 to -50; their combined centre is -200. Dragging by 197 puts the right edge at 147, near l3's left edge.
    const snap = snapMove(rowDoc(), ['l1', 'l2'], 197, 0, 8);
    expect(snap.dx).toBe(200);
  });

  it('does not snap beyond the threshold', () => {
    const snap = snapMove(rowDoc(), ['l2'], 60, 130, 8);
    expect(snap.dx).toBe(60);
    expect(snap.dy).toBe(130);
    expect(snap.guidesX).toEqual([]);
    expect(snap.guidesY).toEqual([]);
  });

  it('returns the movement unchanged for no layers or a bad movement', () => {
    expect(snapMove(rowDoc(), ['nope'], 5, 6, 8)).toEqual({ dx: 5, dy: 6, guidesX: [], guidesY: [] });
    expect(snapMove(rowDoc(), ['l1'], Number.NaN, 6, 8)).toEqual({ dx: 0, dy: 6, guidesX: [], guidesY: [] });
    expect(snapMove(rowDoc(), [], 5, 6, 8).dx).toBe(5);
  });
});

// ---------------------------------------------------------------------------------------------
// Snapping while resizing (D74)
// ---------------------------------------------------------------------------------------------

/** A 1000 × 1000 canvas of unrotated photos, each given by its centre and the size of its picture (shown whole, 1 to 1). */
function photosAt(...boxes: { x: number; y: number; width: number; height?: number }[]): Doc {
  let doc: Doc = { ...createDocument(), size: { preset: 'custom', width: 1000, height: 1000 } };
  boxes.forEach((box, index) => {
    doc = addPhotoLayer(doc, { photoId: `p${index + 1}`, name: `p${index + 1}`, width: box.width, height: box.height ?? box.width }).doc;
    doc = updateLayer(doc, `l${index + 1}`, { x: box.x, y: box.y });
  });
  return doc;
}

const CORNER_SIGNS: Record<Corner, readonly [number, number]> = { nw: [-1, -1], ne: [1, -1], se: [1, 1], sw: [-1, 1] };
const CORNER_ORDER: Corner[] = ['nw', 'ne', 'se', 'sw'];
const OPPOSITE_CORNER: Record<Corner, Corner> = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' };

/** Where a pointer sits when it asks for a frame `width` wide by dragging `corner`: on that corner's diagonal. */
function cornerPointer(layer: PhotoLayer, corner: Corner, width: number): Point {
  const [sx, sy] = CORNER_SIGNS[corner];
  return toCanvas(layer, { x: sx * (width - layer.width / 2), y: sy * ((width * layer.height) / layer.width - layer.height / 2) });
}

/** Where a pointer sits when it asks a side handle for a frame `extent` wide (left, right) or high (top, bottom). */
function sidePointer(layer: PhotoLayer, side: Side, extent: number): Point {
  switch (side) {
    case 'right':
      return toCanvas(layer, { x: extent - layer.width / 2, y: 0 });
    case 'left':
      return toCanvas(layer, { x: layer.width / 2 - extent, y: 0 });
    case 'bottom':
      return toCanvas(layer, { x: 0, y: extent - layer.height / 2 });
    case 'top':
      return toCanvas(layer, { x: 0, y: layer.height / 2 - extent });
  }
}

function cornerOfLayer(layer: PhotoLayer, corner: Corner): Point {
  return must(frameCorners(layer)[CORNER_ORDER.indexOf(corner)]);
}

describe('the extent a side handle asks for', () => {
  it('measures from the opposite side, to where the handle is dragged', () => {
    const layer = plainLayer({ x: 10, y: 20 }); // 400 × 200: x from -190 to 210, y from -80 to 120
    expect(trimExtentAt(layer, 'right', { x: 150, y: 20 })).toBeCloseTo(340, 9);
    expect(trimExtentAt(layer, 'left', { x: -50, y: 20 })).toBeCloseTo(260, 9);
    expect(trimExtentAt(layer, 'bottom', { x: 10, y: 70 })).toBeCloseTo(150, 9);
    expect(trimExtentAt(layer, 'top', { x: 10, y: 0 })).toBeCloseTo(120, 9);
  });

  it('follows the layer’s rotation: at 90° the right-hand handle is at the bottom', () => {
    const turned = plainLayer({ rotation: 90 });
    expect(trimExtentAt(turned, 'right', { x: 0, y: 250 })).toBeCloseTo(450, 9);
    expect(trimExtentAt(turned, 'bottom', { x: -80, y: 0 })).toBeCloseTo(180, 9);
  });

  it('asks trimLayer for the edge to follow the pointer', () => {
    const layer = plainLayer();
    expect(frameBounds(trimLayer(layer, 'right', trimExtentAt(layer, 'right', { x: 100, y: 0 }))).maxX).toBeCloseTo(100, 2);
    expect(frameBounds(trimLayer(layer, 'top', trimExtentAt(layer, 'top', { x: 0, y: -60 }))).minY).toBeCloseTo(-60, 2);
  });
});

describe('snapping while resizing a corner', () => {
  it('snaps onto another photo’s edge, then onto the canvas edge, and the photo keeps its shape', () => {
    const doc = rowDoc();
    const layer = layerOf(doc, 'l2'); // 100 × 100 at x = -100; l3 begins at x = 150
    // The se corner moves along the diagonal: asking for a frame 297 wide puts its right edge 3 short of l3's left edge.
    const result = snapScaleLayer(doc, layer, 'se', cornerPointer(layer, 'se', 297), 8);
    expect(result.layer.width).toBeCloseTo(300, 2);
    expect(result.layer.height).toBeCloseTo(300, 2);
    expect(frameBounds(result.layer).maxX).toBeCloseTo(150, 2);
    expect(result.guidesX).toEqual([150]);
    expect(result.guidesY).toEqual([]);
    // The opposite corner stays where it was.
    expect(cornerOfLayer(result.layer, 'nw').x).toBeCloseTo(-150, 2);
    expect(cornerOfLayer(result.layer, 'nw').y).toBeCloseTo(-50, 2);
    expectAspectInvariant(result.layer);
    // On to the canvas edge: 4 short of x = 500.
    const far = snapScaleLayer(doc, layer, 'se', cornerPointer(layer, 'se', 646), 8);
    expect(frameBounds(far.layer).maxX).toBeCloseTo(500, 2);
    expect(far.guidesX).toEqual([500]);
    expectAspectInvariant(far.layer);
  });

  it('works from every corner: the two edges that meet there snap, the opposite corner stays', () => {
    const doc = rowDoc();
    const layer = layerOf(doc, 'l2'); // 100 × 100 at (-100, 0)
    for (const corner of CORNER_ORDER) {
      const [sx] = CORNER_SIGNS[corner];
      // The corner on the right reaches the canvas edge (x = 500) at a width of 650, the one on the left (x = -500) at 450.
      const width = sx === 1 ? 650 : 450;
      const result = snapScaleLayer(doc, layer, corner, cornerPointer(layer, corner, width - 4), 8);
      expect(result.layer.width).toBeCloseTo(width, 2);
      expect(result.guidesX).toEqual([sx * 500]);
      expect(result.guidesY).toEqual([]);
      const before = cornerOfLayer(layer, OPPOSITE_CORNER[corner]);
      const after = cornerOfLayer(result.layer, OPPOSITE_CORNER[corner]);
      expect(after.x).toBeCloseTo(before.x, 2);
      expect(after.y).toBeCloseTo(before.y, 2);
      expectAspectInvariant(result.layer);
    }
  });

  it('lets the nearer edge snap when both are near a line, and the other lands where the shape puts it', () => {
    // The se corner is at (-150 + w, -50 + w). The neighbour's centre line x = 200 is reached at w = 350, its top edge y = 304 at w = 354.
    const doc = photosAt({ x: -100, y: 0, width: 100 }, { x: 200, y: 354, width: 100 });
    const layer = layerOf(doc, 'l1');
    const nearX = snapScaleLayer(doc, layer, 'se', cornerPointer(layer, 'se', 351.5), 8); // 1.5 from the x line, 2.5 from the y line
    expect(nearX.layer.width).toBeCloseTo(350, 2);
    expect(frameBounds(nearX.layer).maxY).toBeCloseTo(300, 2);
    expect(nearX.guidesX).toEqual([200]);
    expect(nearX.guidesY).toEqual([]);
    const nearY = snapScaleLayer(doc, layer, 'se', cornerPointer(layer, 'se', 352.5), 8); // 2.5 from the x line, 1.5 from the y line
    expect(nearY.layer.width).toBeCloseTo(354, 2);
    expect(frameBounds(nearY.layer).maxX).toBeCloseTo(204, 2);
    expect(nearY.guidesX).toEqual([]);
    expect(nearY.guidesY).toEqual([304]);
  });

  it('draws both guides when one width puts both edges on lines', () => {
    // At w = 350 the se corner is at (200, 300): the neighbour's centre line and its top edge.
    const doc = photosAt({ x: -100, y: 0, width: 100 }, { x: 200, y: 350, width: 100 });
    const layer = layerOf(doc, 'l1');
    const result = snapScaleLayer(doc, layer, 'se', cornerPointer(layer, 'se', 347), 8);
    expect(result.layer.width).toBeCloseTo(350, 2);
    expect(result.guidesX).toEqual([200]);
    expect(result.guidesY).toEqual([300]);
  });

  it('does nothing beyond the threshold, and the threshold is in canvas pixels', () => {
    const doc = rowDoc();
    const layer = layerOf(doc, 'l2');
    const far = cornerPointer(layer, 'se', 250);
    const unsnapped = snapScaleLayer(doc, layer, 'se', far, 8);
    expect(unsnapped.layer).toEqual(scaleLayerFromCorner(layer, 'se', far));
    expect(unsnapped.guidesX).toEqual([]);
    expect(unsnapped.guidesY).toEqual([]);
    // 3 short of l3's edge: a threshold of 2.5 leaves it, 3.5 snaps. (On a zoomed-out view 8 screen pixels are more canvas pixels.)
    const near = cornerPointer(layer, 'se', 297);
    expect(snapScaleLayer(doc, layer, 'se', near, 2.5).layer.width).toBeCloseTo(297, 2);
    expect(snapScaleLayer(doc, layer, 'se', near, 3.5).layer.width).toBeCloseTo(300, 2);
  });

  it('snaps to visible photos only, and never to the lines of the photo being resized', () => {
    const doc = rowDoc();
    const layer = layerOf(doc, 'l2');
    const asked = cornerPointer(layer, 'se', 297);
    expect(snapScaleLayer(doc, layer, 'se', asked, 8).layer.width).toBeCloseTo(300, 2);
    const hidden = updateLayer(doc, 'l3', { hidden: true });
    expect(snapScaleLayer(hidden, layerOf(hidden, 'l2'), 'se', asked, 8).layer.width).toBeCloseTo(297, 2);
    // The photo's own centre line (x = -100) is no line while it resizes: its corner passes 3 beyond it at w = 53.
    const alone = photosAt({ x: -100, y: 30, width: 100 });
    const own = layerOf(alone, 'l1');
    const aloneResult = snapScaleLayer(alone, own, 'se', cornerPointer(own, 'se', 53), 8);
    expect(aloneResult.layer.width).toBeCloseTo(53, 2);
    expect(aloneResult.guidesX).toEqual([]);
    // The same line from another photo does pull it.
    const shared = photosAt({ x: -100, y: 30, width: 100 }, { x: -100, y: 400, width: 100 });
    const pulled = snapScaleLayer(shared, layerOf(shared, 'l1'), 'se', cornerPointer(own, 'se', 53), 8);
    expect(pulled.layer.width).toBeCloseTo(50, 2);
    expect(pulled.guidesX).toEqual([-100]);
  });

  it('never snaps past the frame’s size limits: a line it cannot reach is skipped', () => {
    // A 400 × 100 picture needs a frame at least 64 wide (16 high). Its se corner is at (-200 + w, -50 + w / 4).
    const reachable = photosAt({ x: 0, y: 0, width: 400, height: 100 }, { x: -180, y: 300, width: 100 }); // right edge -130: w = 70
    const wide = layerOf(reachable, 'l1');
    expect(frameWidthLimits(wide.crop).min).toBe(64);
    expect(snapScaleLayer(reachable, wide, 'se', cornerPointer(wide, 'se', 66), 8).layer.width).toBeCloseTo(70, 2);
    const unreachable = photosAt({ x: 0, y: 0, width: 400, height: 100 }, { x: -188, y: 300, width: 100 }); // right edge -138: w = 62
    const short = snapScaleLayer(unreachable, layerOf(unreachable, 'l1'), 'se', cornerPointer(wide, 'se', 66), 8);
    expect(short.layer.width).toBeCloseTo(66, 2);
    expect(short.guidesX).toEqual([]);
    // A 100 × 400 picture is at most 4096 wide (16384 high). Its se corner is at (-4050 + w, -200 + 4w) when it sits at x = -4000.
    const tallAt = (edge: number) => photosAt({ x: -4000, y: 0, width: 100, height: 400 }, { x: edge - 50, y: 700, width: 100 });
    const beyond = tallAt(52); // w = 4102
    const tall = layerOf(beyond, 'l1');
    expect(frameWidthLimits(tall.crop).max).toBe(4096);
    expect(snapScaleLayer(beyond, tall, 'se', cornerPointer(tall, 'se', 4098), 8).layer.width).toBe(4096);
    const within = tallAt(45); // w = 4095
    expect(snapScaleLayer(within, layerOf(within, 'l1'), 'se', cornerPointer(tall, 'se', 4098), 8).layer.width).toBeCloseTo(4095, 2);
  });

  it('snaps a photo turned a quarter turn by its edges as they sit on the canvas, and does not snap it at 30°', () => {
    // A 200 × 100 photo turned 90° covers x -50 to 50 and y -100 to 100; its se corner is the bottom-left one. The neighbour's top edge is y = 300.
    const base = photosAt({ x: 0, y: 0, width: 200, height: 100 }, { x: 0, y: 350, width: 100 });
    const turned = updateLayer(base, 'l1', { rotation: 90 });
    const layer = layerOf(turned, 'l1');
    const result = snapScaleLayer(turned, layer, 'se', cornerPointer(layer, 'se', 397), 8);
    expect(result.layer.rotation).toBe(90);
    expect(result.layer.width).toBeCloseTo(400, 2);
    expect(frameBounds(result.layer).maxY).toBeCloseTo(300, 2);
    expect(frameBounds(result.layer).minY).toBeCloseTo(-100, 2);
    expect(result.guidesY).toEqual([300]);
    expect(result.guidesX).toEqual([]);
    expectAspectInvariant(result.layer);

    const tilted = updateLayer(base, 'l1', { rotation: 30 });
    const tiltedLayer = layerOf(tilted, 'l1');
    const pointer = cornerPointer(tiltedLayer, 'se', 397);
    const tiltedResult = snapScaleLayer(tilted, tiltedLayer, 'se', pointer, 8);
    expect(tiltedResult.layer).toEqual(scaleLayerFromCorner(tiltedLayer, 'se', pointer));
    expect(tiltedResult.guidesX).toEqual([]);
    expect(tiltedResult.guidesY).toEqual([]);
  });

  it('is one undo step for the whole drag, as the stage applies it', () => {
    const origin = rowDoc();
    const layer = layerOf(origin, 'l2');
    let editor = createEditor(origin);
    for (const width of [150, 220, 290, 297, 301]) {
      const snapped = snapScaleLayer(origin, layer, 'se', cornerPointer(layer, 'se', width), 8);
      editor = editDocument(editor, () => replaceLayer(origin, snapped.layer), 'scale:l2');
    }
    editor = endEditRun(editor);
    expect(layerOf(editor.history.present, 'l2').width).toBeCloseTo(300, 2);
    expect(undoEditor(editor).history.present).toEqual(origin);
  });
});

describe('snapping while trimming an edge', () => {
  // A 200 × 100 photo at the canvas centre (x -100 to 100, y -50 to 50) and two neighbours that put lines inside it:
  // one at (-10, 300) with its edges at x = -60, -10 and 40, one at (400, -30) with its edges at y = -80, -30 and 20.
  const doc = photosAt({ x: 0, y: 0, width: 200, height: 100 }, { x: -10, y: 300, width: 100 }, { x: 400, y: -30, width: 100 });
  const layer = layerOf(doc, 'l1');
  const cases = [
    { side: 'right', asked: 143, extent: 140, line: 40, unmoved: ['minX', 'minY', 'maxY'] },
    { side: 'left', asked: 157, extent: 160, line: -60, unmoved: ['maxX', 'minY', 'maxY'] },
    { side: 'bottom', asked: 73, extent: 70, line: 20, unmoved: ['minY', 'minX', 'maxX'] },
    { side: 'top', asked: 77, extent: 80, line: -30, unmoved: ['maxY', 'minX', 'maxX'] },
  ] as const;

  it.each(cases)('snaps the $side edge onto a line within the threshold and keeps the other edges', ({ side, asked, extent, line, unmoved }) => {
    const result = snapTrimLayer(doc, layer, side, sidePointer(layer, side, asked), 8);
    const bounds = frameBounds(result.layer);
    const before = frameBounds(layer);
    const horizontal = side === 'left' || side === 'right';
    expect({ right: bounds.maxX, left: bounds.minX, bottom: bounds.maxY, top: bounds.minY }[side]).toBeCloseTo(line, 2);
    expect(horizontal ? result.layer.width : result.layer.height).toBeCloseTo(extent, 2);
    for (const key of unmoved) expect(bounds[key as keyof Box]).toBeCloseTo(before[key as keyof Box], 2);
    expect(horizontal ? result.guidesX : result.guidesY).toEqual([line]);
    expect(horizontal ? result.guidesY : result.guidesX).toEqual([]);
    expectAspectInvariant(result.layer);
  });

  it('does nothing beyond the threshold', () => {
    const pointer = sidePointer(layer, 'right', 160); // the right edge at x = 60, 20 from the nearest line
    const result = snapTrimLayer(doc, layer, 'right', pointer, 8);
    expect(result.layer).toEqual(trimLayer(layer, 'right', trimExtentAt(layer, 'right', pointer)));
    expect(result.guidesX).toEqual([]);
    expect(result.guidesY).toEqual([]);
    expect(snapTrimLayer(doc, layer, 'right', sidePointer(layer, 'right', 143), 2.5).layer.width).toBeCloseTo(143, 2);
  });

  it('never trims past the photo’s own edge: a line it cannot reach is skipped, a reachable one is not', () => {
    // A 400 × 100 picture shown through a 200-wide frame (the crop starts 100 in), so its right edge can reach x = 200 and no further.
    const photoEdge = (edge: number, flipX = false) => {
      const base = photosAt({ x: 0, y: 0, width: 400, height: 100 }, { x: edge - 50, y: 300, width: 100 });
      const cropped = setLayerCropRect(layerOf(base, 'l1'), { x: 100, width: 200 });
      return updateLayer(replaceLayer(base, cropped), 'l1', { flipX });
    };
    const out = photoEdge(203); // a line at x = 203: an extent of 303, past the photo
    const outLayer = layerOf(out, 'l1');
    expect(outLayer.width).toBeCloseTo(200, 2);
    const blocked = snapTrimLayer(out, outLayer, 'right', sidePointer(outLayer, 'right', 301), 8);
    expect(blocked.layer.width).toBeCloseTo(300, 2);
    expect(blocked.layer.crop.x + blocked.layer.crop.width).toBeLessThanOrEqual(400 + 1e-6);
    expect(blocked.guidesX).toEqual([]);
    const inside = photoEdge(197); // a line at x = 197: an extent of 297, which the photo has
    const insideLayer = layerOf(inside, 'l1');
    const reached = snapTrimLayer(inside, insideLayer, 'right', sidePointer(insideLayer, 'right', 301), 8);
    expect(reached.layer.width).toBeCloseTo(297, 2);
    expect(reached.guidesX).toEqual([197]);
    expectAspectInvariant(reached.layer);
    // The unreachable line is skipped, not the whole drag: with a reachable one a little further off, that one snaps.
    const twoLines = photosAt({ x: 0, y: 0, width: 400, height: 100 }, { x: 153, y: 300, width: 100 }, { x: 147, y: 500, width: 100 }); // lines at x = 203 and x = 197
    const both = replaceLayer(twoLines, setLayerCropRect(layerOf(twoLines, 'l1'), { x: 100, width: 200 }));
    const bothLayer = layerOf(both, 'l1');
    const skipped = snapTrimLayer(both, bothLayer, 'right', sidePointer(bothLayer, 'right', 301), 8);
    expect(skipped.layer.width).toBeCloseTo(297, 2);
    expect(skipped.guidesX).toEqual([197]);
  });

  it('knows which side of the photo a flipped layer reaches for', () => {
    // Crop starting 50 in from the left of a 400-wide photo: 150 spare on the right, 50 on the left. Flipped, the visible right edge reaches for the left spare.
    const base = photosAt({ x: 0, y: 0, width: 400, height: 100 }, { x: 150, y: 300, width: 100 }); // lines at x = 100, 150, 200: an extent of 300 for the right edge
    const cropped = replaceLayer(base, setLayerCropRect(layerOf(base, 'l1'), { x: 50, width: 200 }));
    const plain = layerOf(cropped, 'l1');
    expect(snapTrimLayer(cropped, plain, 'right', sidePointer(plain, 'right', 297), 8).layer.width).toBeCloseTo(300, 2);
    const mirrored = updateLayer(cropped, 'l1', { flipX: true });
    const flipped = layerOf(mirrored, 'l1');
    // Only 50 spare: the frame stops at 250, so the line at an extent of 300 is out of reach.
    const result = snapTrimLayer(mirrored, flipped, 'right', sidePointer(flipped, 'right', 297), 8);
    expect(result.layer.width).toBeCloseTo(250, 2);
    expect(result.layer.crop.x).toBeCloseTo(0, 6);
  });

  it('never snaps below the frame’s smallest size', () => {
    // The left edge is at x = -100; a line at x = -90 would leave a frame 10 wide, below the smallest of 16.
    const near = photosAt({ x: 0, y: 0, width: 200, height: 100 }, { x: -140, y: 300, width: 100 });
    const wide = layerOf(near, 'l1');
    const result = snapTrimLayer(near, wide, 'right', sidePointer(wide, 'right', 13), 8);
    expect(result.layer.width).toBeCloseTo(MIN_FRAME, 2);
    expect(result.guidesX).toEqual([]);
  });

  it('snaps the edge that moves on the canvas: at 90° the right-hand handle moves the bottom edge', () => {
    const base = photosAt({ x: 0, y: 0, width: 200, height: 100 }, { x: 300, y: -10, width: 100 }); // the neighbour's edges are at y = -60, -10, 40
    const turned = updateLayer(base, 'l1', { rotation: 90 });
    const layer = layerOf(turned, 'l1');
    // The right-hand handle is at the bottom: asking for a width of 143 puts the bottom edge at y = 43, 3 past the line at 40.
    const result = snapTrimLayer(turned, layer, 'right', sidePointer(layer, 'right', 143), 8);
    expect(result.layer.rotation).toBe(90);
    expect(frameBounds(result.layer).maxY).toBeCloseTo(40, 2);
    expect(frameBounds(result.layer).minY).toBeCloseTo(-100, 2);
    expect(result.guidesY).toEqual([40]);
    expect(result.guidesX).toEqual([]);
    expectAspectInvariant(result.layer);

    const tilted = updateLayer(base, 'l1', { rotation: 30 });
    const tiltedLayer = layerOf(tilted, 'l1');
    const pointer = sidePointer(tiltedLayer, 'right', 143);
    const tiltedResult = snapTrimLayer(tilted, tiltedLayer, 'right', pointer, 8);
    expect(tiltedResult.layer).toEqual(trimLayer(tiltedLayer, 'right', trimExtentAt(tiltedLayer, 'right', pointer)));
    expect(tiltedResult.guidesX).toEqual([]);
    expect(tiltedResult.guidesY).toEqual([]);
  });

  it('is one undo step for the whole drag, as the stage applies it', () => {
    let editor = createEditor(doc);
    for (const asked of [190, 160, 146, 143, 141]) {
      const snapped = snapTrimLayer(doc, layer, 'right', sidePointer(layer, 'right', asked), 8);
      editor = editDocument(editor, () => replaceLayer(doc, snapped.layer), 'trim:l1');
    }
    editor = endEditRun(editor);
    expect(layerOf(editor.history.present, 'l1').width).toBeCloseTo(140, 2);
    expect(undoEditor(editor).history.present).toEqual(doc);
  });
});

describe('align and distribute', () => {
  it('aligns several layers to the edge of the selection', () => {
    const doc = rowDoc();
    const left = alignLayers(doc, ['l1', 'l2', 'l3'], 'left');
    expect(left.layers.map((layer) => layer.x)).toEqual([-300, -300, -300]);
    const right = alignLayers(doc, ['l1', 'l2', 'l3'], 'right');
    expect(right.layers.map((layer) => layer.x)).toEqual([200, 200, 200]);
    const centre = alignLayers(doc, ['l1', 'l2', 'l3'], 'centre');
    expect(centre.layers.map((layer) => layer.x)).toEqual([-50, -50, -50]);
  });

  it('aligns vertically too', () => {
    let doc = rowDoc();
    doc = updateLayer(updateLayer(doc, 'l1', { y: -200 }), 'l3', { y: 100 });
    expect(alignLayers(doc, ['l1', 'l2', 'l3'], 'top').layers.map((layer) => layer.y)).toEqual([-200, -200, -200]);
    expect(alignLayers(doc, ['l1', 'l2', 'l3'], 'bottom').layers.map((layer) => layer.y)).toEqual([100, 100, 100]);
    expect(alignLayers(doc, ['l1', 'l2', 'l3'], 'middle').layers.map((layer) => layer.y)).toEqual([-50, -50, -50]);
  });

  it('aligns a single layer to the canvas', () => {
    const doc = rowDoc();
    expect(layerOf(alignLayers(doc, ['l2'], 'left'), 'l2').x).toBe(-450);
    expect(layerOf(alignLayers(doc, ['l2'], 'right'), 'l2').x).toBe(450);
    expect(layerOf(alignLayers(doc, ['l2'], 'centre'), 'l2').x).toBe(0);
    expect(layerOf(alignLayers(doc, ['l2'], 'top'), 'l2').y).toBe(-450);
    expect(layerOf(alignLayers(doc, ['l2'], 'bottom'), 'l2').y).toBe(450);
  });

  it('aligns a rotated layer by its bounding box', () => {
    const doc = updateLayer(rowDoc(), 'l1', { rotation: 45, x: 0, y: 0 });
    const aligned = layerOf(alignLayers(doc, ['l1'], 'left'), 'l1');
    // A 100 × 100 square turned 45° reaches 70.71 either side of its centre.
    expect(aligned.x).toBeCloseTo(-500 + 70.711, 2);
  });

  it('leaves locked layers where they are and ignores unknown ids', () => {
    const doc = updateLayer(rowDoc(), 'l2', { locked: true });
    const aligned = alignLayers(doc, ['l1', 'l2', 'l3'], 'left');
    expect(layerOf(aligned, 'l2').x).toBe(-100);
    expect(layerOf(aligned, 'l1').x).toBe(-300);
    expect(layerOf(aligned, 'l3').x).toBe(-300);
    expect(alignLayers(doc, ['l2'], 'left')).toBe(doc);
    expect(alignLayers(doc, ['nope'], 'left')).toBe(doc);
    expect(alignLayers(doc, [], 'left')).toBe(doc);
  });

  it('distributes three layers so the gaps are equal', () => {
    const next = distributeLayers(rowDoc(), ['l1', 'l2', 'l3'], 'horizontal');
    // Outer layers stay at -300 and 200; the middle one moves so both gaps are 150.
    expect(next.layers.map((layer) => layer.x)).toEqual([-300, -50, 200]);
  });

  it('distributes vertically', () => {
    let doc = rowDoc();
    doc = updateLayer(updateLayer(updateLayer(doc, 'l1', { x: 0, y: -300 }), 'l2', { x: 0, y: -250 }), 'l3', { x: 0, y: 200 });
    expect(distributeLayers(doc, ['l1', 'l2', 'l3'], 'vertical').layers.map((layer) => layer.y)).toEqual([-300, -50, 200]);
  });

  it('needs three unlocked layers', () => {
    const doc = rowDoc();
    expect(distributeLayers(doc, ['l1', 'l2'], 'horizontal')).toBe(doc);
    expect(distributeLayers(updateLayer(doc, 'l2', { locked: true }), ['l1', 'l2', 'l3'], 'horizontal').layers.map((layer) => layer.x)).toEqual([-300, -100, 200]);
  });
});

// ---------------------------------------------------------------------------------------------
// Canvas size, Fit everything, Fill canvas
// ---------------------------------------------------------------------------------------------

describe('canvas size', () => {
  it('lists the presets of the design', () => {
    expect(SIZE_PRESETS.map((preset) => [preset.id, preset.width, preset.height])).toEqual([
      ['square', 1080, 1080],
      ['story', 1080, 1920],
      ['link', 1200, 630],
      ['banner', 1500, 500],
      ['a4', 2480, 3508],
      ['photo', 1800, 1200],
      ['custom', 0, 0],
    ]);
  });

  it('picks a preset and keeps the arrangement centred, because positions are offsets from the centre', () => {
    const doc = docOf(3);
    const story = setSizePreset(doc, 'story');
    expect(story.size).toEqual({ preset: 'story', width: 1080, height: 1920 });
    expect(story.layers).toBe(doc.layers);
    expect(setSizePreset(story, 'story')).toBe(story);
    expect(setSizePreset(doc, 'nope' as never)).toBe(doc);
  });

  it('switching to custom keeps the size', () => {
    const custom = setSizePreset(setSizePreset(createDocument(), 'banner'), 'custom');
    expect(custom.size).toEqual({ preset: 'custom', width: 1500, height: 500 });
  });

  it('clamps a custom size to 64–8192 and makes it custom', () => {
    const doc = createDocument();
    expect(setCustomSize(doc, 10, 99999).size).toEqual({ preset: 'custom', width: 64, height: 8192 });
    expect(setCustomSize(doc, 800.6, 600.4).size).toEqual({ preset: 'custom', width: 801, height: 600 });
    expect(setCustomSize(doc, Number.NaN, Number.NaN).size).toEqual({ preset: 'custom', width: 1080, height: 1080 });
    const custom = setCustomSize(doc, 800, 600);
    expect(setCustomSize(custom, 800, 600)).toBe(custom);
  });

  it('swaps portrait and landscape', () => {
    const story = setSizePreset(createDocument(), 'story');
    expect(swapOrientation(story).size).toEqual({ preset: 'custom', width: 1920, height: 1080 });
    expect(swapOrientation(swapOrientation(story)).size).toEqual({ preset: 'custom', width: 1080, height: 1920 });
    const square = createDocument();
    expect(swapOrientation(square)).toBe(square);
  });
});

describe('Fit everything', () => {
  function twoPhotos(): Doc {
    let doc = createDocument();
    doc = addPhotoLayer(doc, { photoId: 'p1', name: 'a', width: 200, height: 100 }).doc;
    doc = addPhotoLayer(doc, { photoId: 'p2', name: 'b', width: 200, height: 100 }).doc;
    doc = updateLayer(doc, 'l1', { x: -100, y: 0 });
    doc = updateLayer(doc, 'l2', { x: 100, y: 0 });
    return doc;
  }

  it('scales the whole arrangement to fit the canvas with a 4% margin, centred', () => {
    const doc: Doc = { ...twoPhotos(), size: { preset: 'custom', width: 1000, height: 1000 } };
    const fitted = fitEverything(doc);
    // The union is 400 × 100 and the canvas leaves 40 free on each side, so the factor is (1000 - 2 × 40) ÷ 400 = 2.3.
    expect(layerOf(fitted, 'l1')).toMatchObject({ x: -230, y: 0, width: 460, height: 230 });
    expect(layerOf(fitted, 'l2')).toMatchObject({ x: 230, y: 0, width: 460, height: 230 });
    for (const layer of fitted.layers) expectAspectInvariant(layer);
  });

  it('keeps the relative arrangement: distances and sizes scale by the same factor', () => {
    const doc = twoPhotos();
    const fitted = fitEverything(doc);
    const factor = layerOf(fitted, 'l1').width / layerOf(doc, 'l1').width;
    expect(layerOf(fitted, 'l2').width / layerOf(doc, 'l2').width).toBeCloseTo(factor, 6);
    expect(layerOf(fitted, 'l2').x - layerOf(fitted, 'l1').x).toBeCloseTo((layerOf(doc, 'l2').x - layerOf(doc, 'l1').x) * factor, 2);
  });

  it('centres an arrangement that sat off to one side', () => {
    let doc = twoPhotos();
    doc = updateLayers(doc, ['l1', 'l2'], { y: 300 });
    doc = updateLayer(doc, 'l1', { x: 200 });
    doc = updateLayer(doc, 'l2', { x: 400 });
    const fitted = fitEverything(doc);
    const first = layerOf(fitted, 'l1');
    const second = layerOf(fitted, 'l2');
    expect((first.x + second.x) / 2).toBeCloseTo(0, 2);
    expect(first.y).toBeCloseTo(0, 2);
  });

  it('shrinks an arrangement that is too big, and uses a tall canvas’ width', () => {
    const doc = fitEverything(updateLayer(twoPhotos(), 'l1', { width: 3000 }));
    for (const layer of doc.layers) {
      expect(Math.abs(layer.x) + layer.width / 2).toBeLessThanOrEqual(540 + 1e-6);
    }
    const story = fitEverything(setSizePreset(twoPhotos(), 'story'));
    const left = layerOf(story, 'l1');
    expect(left.x - left.width / 2).toBeCloseTo(-540 + 43.2, 1);
  });

  it('scales borders, radii and shadows with the photos', () => {
    const doc = updateLayer(twoPhotos(), 'l1', { border: { width: 10, color: '#ffffff' }, radius: 8, shadow: { enabled: true, color: '#000000', blur: 20, offsetX: 4, offsetY: 6 } });
    const fitted = fitEverything({ ...doc, size: { preset: 'custom', width: 1000, height: 1000 } });
    const layer = layerOf(fitted, 'l1');
    expect(layer.border.width).toBeCloseTo(23, 3);
    expect(layer.radius).toBeCloseTo(18.4, 3);
    expect(layer.shadow).toMatchObject({ blur: 46, offsetX: 9.2, offsetY: 13.8 });
  });

  it('does not count hidden layers, but moves and scales them with the rest', () => {
    let doc: Doc = { ...twoPhotos(), size: { preset: 'custom', width: 1000, height: 1000 } };
    doc = updateLayer(doc, 'l2', { hidden: true, x: 5000 });
    const fitted = fitEverything(doc);
    // Only l1 counts: 200 × 100 grows by (1000 - 80) / 200 = 4.6 and is centred.
    expect(layerOf(fitted, 'l1')).toMatchObject({ x: 0, y: 0, width: 920 });
    expect(layerOf(fitted, 'l2').hidden).toBe(true);
    expect(layerOf(fitted, 'l2').width).toBe(920);
  });

  it('is a no-op for an empty canvas, only hidden layers, and an arrangement that already fits', () => {
    const empty = createDocument();
    expect(fitEverything(empty)).toBe(empty);
    const hidden = updateLayers(twoPhotos(), ['l1', 'l2'], { hidden: true });
    expect(fitEverything(hidden)).toBe(hidden);
    const once = fitEverything(twoPhotos());
    expect(fitEverything(once)).toBe(once);
  });
});

describe('Fill canvas', () => {
  it('makes a photo cover the canvas with a centred crop and sends it to the back', () => {
    const doc = setSizePreset(docOf(3), 'story');
    const filled = fillCanvas(doc, 'l3');
    expect(ids(filled)[0]).toBe('l3');
    const layer = layerOf(filled, 'l3');
    expect(layer).toMatchObject({ x: 0, y: 0, width: 1080, rotation: 0, shape: 'rectangle' });
    expect(layer.height).toBeCloseTo(1920, 6);
    // The crop has the canvas's aspect ratio and sits in the middle of the 2000 × 1000 picture.
    expect(layer.crop.width / layer.crop.height).toBeCloseTo(1080 / 1920, 9);
    expect(layer.crop.height).toBe(1000);
    expect(layer.crop.x + layer.crop.width / 2).toBeCloseTo(1000, 6);
    expectAspectInvariant(layer);
  });

  it('covers a landscape canvas from a tall photo', () => {
    const doc = setSizePreset(docOf(1, 800, 1600), 'link');
    const layer = layerOf(fillCanvas(doc, 'l1'), 'l1');
    expect(layer.width).toBe(1200);
    expect(layer.height).toBeCloseTo(630, 6);
    expect(layer.crop.width).toBe(800);
    expect(layer.crop.y + layer.crop.height / 2).toBeCloseTo(800, 6);
  });

  it('turns a rotated or rounded photo back into a plain rectangle, and keeps its flips and effects', () => {
    let doc = docOf(1);
    doc = updateLayer(doc, 'l1', { rotation: 33, shape: 'ellipse', flipX: true, opacity: 70, border: { width: 4, color: '#ff0000' } });
    const layer = layerOf(fillCanvas(doc, 'l1'), 'l1');
    expect(layer).toMatchObject({ rotation: 0, shape: 'rectangle', flipX: true, opacity: 70 });
    expect(layer.border.width).toBe(4);
  });

  it('leaves the document alone for an unknown layer', () => {
    const doc = docOf(2);
    expect(fillCanvas(doc, 'nope')).toBe(doc);
  });

  it('works for a photo already filling the canvas', () => {
    const once = fillCanvas(docOf(1), 'l1');
    expect(fillCanvas(once, 'l1')).toBe(once);
  });
});

// ---------------------------------------------------------------------------------------------
// Adding photos: types, caps and messages
// ---------------------------------------------------------------------------------------------

describe('working size', () => {
  it('keeps a small photo as it is and never enlarges', () => {
    expect(workingSize(1200, 800)).toEqual({ width: 1200, height: 800, scaled: false });
    expect(workingSize(2560, 1440)).toEqual({ width: 2560, height: 1440, scaled: false });
    expect(workingSize(1, 1)).toEqual({ width: 1, height: 1, scaled: false });
  });

  it('shrinks the long side to 2560 and keeps the ratio', () => {
    expect(workingSize(4032, 3024)).toEqual({ width: 2560, height: 1920, scaled: true });
    expect(workingSize(3024, 4032)).toEqual({ width: 1920, height: 2560, scaled: true });
    expect(workingSize(8000, 2000)).toEqual({ width: 2560, height: 640, scaled: true });
    expect(WORKING_SIDE).toBe(2560);
  });

  it('never makes a side zero', () => {
    expect(workingSize(100000, 10)).toEqual({ width: 2560, height: 1, scaled: true });
  });

  it('takes a custom limit and copes with bad numbers', () => {
    expect(workingSize(4000, 2000, 1000)).toEqual({ width: 1000, height: 500, scaled: true });
    expect(workingSize(Number.NaN, Number.NaN)).toEqual({ width: 1, height: 1, scaled: false });
    expect(workingSize(-5, 0)).toEqual({ width: 1, height: 1, scaled: false });
  });
});

describe('classifying a file from its first bytes', () => {
  const file = (name: string, size = 3_000_000) => ({ name, size });

  it('accepts each picture type and reads its size from the header', () => {
    expect(classifyPhotoFile(file('a.png'), pngHead(4000, 3000))).toEqual({ ok: true, kind: 'png', width: 4000, height: 3000 });
    expect(classifyPhotoFile(file('a.jpg'), jpegHead(4032, 3024))).toEqual({ ok: true, kind: 'jpeg', width: 4032, height: 3024 });
    expect(classifyPhotoFile(file('a.gif'), gifHead(320, 240))).toEqual({ ok: true, kind: 'gif', width: 320, height: 240 });
    expect(classifyPhotoFile(file('a.webp'), webpHead(1024, 768))).toEqual({ ok: true, kind: 'webp', width: 1024, height: 768 });
    expect(classifyPhotoFile(file('a.avif'), isoHead('avif', { width: 1600, height: 900 }))).toEqual({ ok: true, kind: 'avif', width: 1600, height: 900 });
  });

  it('recognises a HEIC photo from its header, whatever its name or type says', () => {
    expect(classifyPhotoFile(file('IMG_0001.HEIC'), isoHead('heic', { width: 4032, height: 3024 }))).toEqual({ ok: true, kind: 'heic', width: 4032, height: 3024 });
    expect(classifyPhotoFile(file('photo.jpg'), isoHead('heic', { width: 100, height: 100 }))).toMatchObject({ ok: true, kind: 'heic' });
  });

  it('lets a HEIC through when its size cannot be read, so the browser can try', () => {
    expect(classifyPhotoFile(file('IMG_0002.heic'), isoHead('heic'))).toEqual({ ok: true, kind: 'heic', width: null, height: null });
    const huge = classifyPhotoFile(file('IMG_0003.heic', MAX_FILE_BYTES + 1), isoHead('heic'));
    expect(huge).toMatchObject({ ok: false, reason: 'rejected' });
  });

  it('turns down files that are not pictures', () => {
    const verdict = classifyPhotoFile(file('notes.txt', 40), pad(text('hello there, this is not a picture at all')));
    expect(verdict).toEqual({ ok: false, reason: 'not-picture', message: 'notes.txt is not a picture.' });
    expect(classifyPhotoFile(file('empty.bin', 0), new Uint8Array(0))).toMatchObject({ ok: false, reason: 'not-picture' });
    expect(classifyPhotoFile(file('logo.svg'), pad(text('<svg xmlns="http://www.w3.org/2000/svg"></svg>')))).toMatchObject({ ok: false, reason: 'not-picture' });
  });

  it('turns down an empty, too large or too big picture, and a damaged header', () => {
    expect(classifyPhotoFile(file('a.png', 0), pngHead(10, 10))).toMatchObject({ ok: false, reason: 'rejected', message: 'a.png is empty.' });
    const large = classifyPhotoFile(file('a.jpg', 30 * 1024 * 1024), jpegHead(4000, 3000));
    expect(large).toMatchObject({ ok: false, reason: 'rejected' });
    expect(large.ok === false && large.message).toContain('30 MB');
    expect(large.ok === false && large.message).toContain('25 MB');
    const pixels = classifyPhotoFile(file('a.png'), pngHead(10000, 10000));
    expect(pixels.ok === false && pixels.message).toContain('100.0 MP');
    expect(pixels.ok === false && pixels.message).toContain('50 MP');
    const damaged = classifyPhotoFile(file('a.jpg'), pad(bytes(0xff, 0xd8, 0xff, 0xe0)));
    expect(damaged).toEqual({ ok: false, reason: 'rejected', message: 'a.jpg could not be read as a picture. It may be damaged.' });
    expect(classifyPhotoFile(file('a.png'), pngHead(0, 0))).toMatchObject({ ok: false, reason: 'rejected' });
  });

  it('allows exactly the caps', () => {
    expect(classifyPhotoFile(file('a.jpg', MAX_FILE_BYTES), jpegHead(10000, 5000))).toMatchObject({ ok: true });
    expect(classifyPhotoFile(file('a.jpg', MAX_FILE_BYTES + 1), jpegHead(100, 100))).toMatchObject({ ok: false });
  });

  it('accepts what the rules say', () => {
    expect(PHOTO_FILE_RULES.types).toContain('image/heic');
    expect(PHOTO_FILE_RULES.maxBytes).toBe(25 * 1024 * 1024);
    expect(PHOTO_FILE_RULES.maxPixels).toBe(50_000_000);
  });
});

describe('names and messages', () => {
  it('names a layer after its file', () => {
    expect(photoNameFromFile('IMG_0001.JPG')).toBe('IMG_0001');
    expect(photoNameFromFile('holiday  at   the beach.png')).toBe('holiday at the beach');
    expect(photoNameFromFile('archive.tar.gz')).toBe('archive.tar');
    expect(photoNameFromFile('.jpg')).toBe('Photo');
    expect(photoNameFromFile('')).toBe('Photo');
    expect(photoNameFromFile('no-extension')).toBe('no-extension');
  });

  it('says plainly why a browser could not decode a file', () => {
    expect(decodeProblem('heic', 'IMG_1.heic')).toBe(HEIC_MESSAGE);
    expect(HEIC_MESSAGE).toBe('HEIC photos open only in Safari. Convert it to JPEG first.');
    expect(decodeProblem('avif', 'a.avif')).toBe('a.avif is an AVIF picture, which this browser cannot open.');
    expect(decodeProblem('jpeg', 'a.jpg')).toBe('a.jpg could not be decoded. It may be damaged.');
    expect(decodeProblem(null, 'a.bin')).toBe('a.bin could not be decoded. It may be damaged.');
  });

  it('checks the size of a decoded picture', () => {
    expect(pictureSizeProblem('a.heic', 4032, 3024)).toBeNull();
    expect(pictureSizeProblem('a.heic', 10000, 10000)).toContain('100.0 MP');
    expect(pictureSizeProblem('a.heic', 0, 100)).toContain('could not be read');
  });

  it('counts files that are not pictures and lists the other problems', () => {
    const summary = summariseImport({
      added: 3,
      skipped: [
        { name: 'a.txt', reason: 'not-picture', message: 'a.txt is not a picture.' },
        { name: 'b.txt', reason: 'not-picture', message: 'b.txt is not a picture.' },
        { name: 'IMG_9.heic', reason: 'decode', message: HEIC_MESSAGE },
        { name: 'big.png', reason: 'rejected', message: 'big.png is 30 MB. The limit for a photo is 25 MB.' },
      ],
    });
    expect(summary.status).toBe('Added 3 photos.');
    expect(summary.problems).toEqual(['2 files skipped: not pictures', `IMG_9.heic: ${HEIC_MESSAGE}`, 'big.png is 30 MB. The limit for a photo is 25 MB.']);
  });

  it('uses the singular, and counts photos past the cap', () => {
    const summary = summariseImport({
      added: 1,
      skipped: [
        { name: 'a.txt', reason: 'not-picture', message: '' },
        { name: 'p1.jpg', reason: 'over-cap', message: '' },
      ],
    });
    expect(summary.status).toBe('Added 1 photo.');
    expect(summary.problems).toEqual(['1 file skipped: not a picture', `1 photo skipped: a collage holds at most ${MAX_PHOTOS} photos`]);
    expect(summariseImport({ added: 0, skipped: [{ name: 'a', reason: 'over-cap', message: '' }, { name: 'b', reason: 'over-cap', message: '' }] }).problems).toEqual([`2 photos skipped: a collage holds at most ${MAX_PHOTOS} photos`]);
  });

  it('lists only the first few problems and counts the rest', () => {
    const skipped = Array.from({ length: 7 }, (_, index) => ({ name: `f${index}.png`, reason: 'decode' as const, message: `f${index}.png could not be decoded. It may be damaged.` }));
    const summary = summariseImport({ added: 0, skipped });
    expect(summary.status).toBe('');
    expect(summary.problems).toHaveLength(5);
    expect(summary.problems[4]).toBe('and 3 more could not be added.');
  });

  it('says nothing for an empty import', () => {
    expect(summariseImport({ added: 0, skipped: [] })).toEqual({ status: '', problems: [] });
  });
});

// ---------------------------------------------------------------------------------------------
// Export and the scale rule
// ---------------------------------------------------------------------------------------------

describe('effect lengths and the scale rule', () => {
  const styled = plainLayer({
    shape: 'rounded',
    radius: 30,
    border: { width: 6, color: '#ffffff' },
    shadow: { enabled: true, color: '#00000080', blur: 18, offsetX: 4, offsetY: 9 },
  });

  it('gives the lengths in device pixels at 1×', () => {
    expect(effectLengths(styled, 1)).toEqual({ border: 6, radius: 30, shadowBlur: 18, shadowOffsetX: 4, shadowOffsetY: 9 });
  });

  it('multiplies every length by the export scale, so 3× looks like the preview, only sharper', () => {
    const at1 = effectLengths(styled, 1);
    for (const scale of [1, 2, 3]) {
      const lengths = effectLengths(styled, scale);
      for (const key of Object.keys(at1) as (keyof typeof at1)[]) expect(lengths[key]).toBeCloseTo(at1[key] * scale, 9);
    }
    expect(effectLengths(styled, 3)).toEqual({ border: 18, radius: 90, shadowBlur: 54, shadowOffsetX: 12, shadowOffsetY: 27 });
  });

  it('holds for every shape and any style', () => {
    for (const shape of ['rectangle', 'rounded', 'ellipse'] as const) {
      const layer = plainLayer({ shape, radius: 55, border: { width: 3.5, color: '#000000' }, shadow: { enabled: true, color: '#000000', blur: 7.25, offsetX: -3, offsetY: 11.5 } });
      const one = effectLengths(layer, 1);
      const three = effectLengths(layer, 3);
      expect(three.border).toBeCloseTo(one.border * 3, 9);
      expect(three.radius).toBeCloseTo(one.radius * 3, 9);
      expect(three.shadowBlur).toBeCloseTo(one.shadowBlur * 3, 9);
      expect(three.shadowOffsetX).toBeCloseTo(one.shadowOffsetX * 3, 9);
      expect(three.shadowOffsetY).toBeCloseTo(one.shadowOffsetY * 3, 9);
    }
  });

  it('is zero for the shadow when it is off and for the radius unless the shape is rounded', () => {
    const plain = plainLayer({ shape: 'rectangle', radius: 40, shadow: { enabled: false, color: '#000000', blur: 30, offsetX: 5, offsetY: 5 } });
    expect(effectLengths(plain, 2)).toEqual({ border: 0, radius: 0, shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 });
  });

  it('keeps a rounded radius inside half the shorter side', () => {
    const layer = plainLayer({ shape: 'rounded', radius: 5000 });
    expect(effectLengths(layer, 1).radius).toBe(100);
    expect(effectLengths(layer, 3).radius).toBe(300);
  });

  it('treats a bad scale as 1× and a huge one as the limit', () => {
    expect(effectLengths(styled, Number.NaN).border).toBe(6);
    expect(effectLengths(styled, -4).border).toBe(0);
    expect(effectLengths(styled, 1000).border).toBe(96);
  });
});

describe('colour strength', () => {
  it('reads the strength from the alpha', () => {
    expect(colorStrength('#00000073')).toBe(45);
    expect(colorStrength('#000000ff')).toBe(100);
    expect(colorStrength('#00000000')).toBe(0);
    expect(colorStrength('#abc')).toBe(100);
    expect(colorStrength('#123456')).toBe(100);
    expect(colorStrength('not a colour')).toBe(100);
  });

  it('sets the strength and keeps the colour', () => {
    expect(withColorStrength('#112233', 50)).toBe('#11223380');
    expect(withColorStrength('#11223380', 100)).toBe('#112233');
    expect(withColorStrength('#112233cc', 0)).toBe('#11223300');
    expect(withColorStrength('#ABC', 50)).toBe('#aabbcc80');
    expect(colorStrength(withColorStrength('#445566', 45))).toBe(45);
  });

  it('leaves what is not a hex colour alone and clamps what is not a strength', () => {
    expect(withColorStrength('red', 50)).toBe('red');
    expect(withColorStrength('#112233', 500)).toBe('#112233');
    expect(withColorStrength('#112233', -5)).toBe('#11223300');
    expect(withColorStrength('#112233', Number.NaN)).toBe('#112233');
  });
});

describe('the preview backing scale', () => {
  it('is the screen scale times the pixel ratio when that fits', () => {
    expect(previewScale({ width: 1080, height: 1080 }, 0.5, 2)).toBe(1);
    expect(previewScale({ width: 1080, height: 1920 }, 0.25, 1)).toBe(0.25);
  });

  it('is lowered so the backing store stays inside the pixel budget', () => {
    const size = { width: 8192, height: 8192 };
    const scale = previewScale(size, 1, 2);
    expect(size.width * scale * (size.height * scale)).toBeLessThanOrEqual(MAX_PREVIEW_PIXELS * 1.0001);
    expect(scale).toBeCloseTo(Math.sqrt(MAX_PREVIEW_PIXELS / (8192 * 8192)), 9);
  });

  it('is lowered so no side passes the side limit', () => {
    const scale = previewScale({ width: 8192, height: 64 }, 4, 4);
    expect(8192 * scale).toBeLessThanOrEqual(MAX_PREVIEW_SIDE + 1e-9);
  });

  it('copes with bad numbers', () => {
    expect(previewScale({ width: 1000, height: 1000 }, Number.NaN, Number.NaN)).toBe(1);
    expect(previewScale({ width: 0, height: 0 }, 1, 1)).toBeGreaterThan(0);
    expect(previewScale({ width: 1000, height: 1000 }, -5, 1)).toBeGreaterThan(0);
  });
});

describe('export names and descriptions', () => {
  it('names the file photo-collage with the right extension', () => {
    expect(exportFileName('png')).toBe(`${FALLBACK_FILE_NAME}.png`);
    expect(exportFileName('jpg')).toBe('photo-collage.jpg');
    expect(exportFileName('webp')).toBe('photo-collage.webp');
    expect(exportFileName('../evil')).toBe('photo-collage.png');
  });

  it('describes the canvas for a screen reader', () => {
    expect(describeCollage(createDocument())).toBe('Collage canvas, 1080 by 1080 pixels, no photos yet.');
    expect(describeCollage(docOf(1))).toBe('Collage canvas, 1080 by 1080 pixels, 1 photo.');
    expect(describeCollage(setSizePreset(docOf(3), 'story'))).toBe('Collage canvas, 1080 by 1920 pixels, 3 photos.');
  });

  it('draws only the visible layers, bottom to top', () => {
    const doc = updateLayer(docOf(3), 'l2', { hidden: true });
    expect(drawableLayers(doc).map((layer) => layer.id)).toEqual(['l1', 'l3']);
  });
});

// ---------------------------------------------------------------------------------------------
// Pictures, history and memory
// ---------------------------------------------------------------------------------------------

describe('which pictures are in use', () => {
  it('lists the pictures a document uses, once each', () => {
    const doc = duplicateLayers(docOf(2), ['l1']).doc;
    expect([...docPhotoIds(doc)].sort()).toEqual(['p1', 'p2']);
    expect(docPhotoIds(createDocument()).size).toBe(0);
  });

  it('counts the present, every undo step and every redo step', () => {
    let editor = addPhotoToEditor(createEditor(), photo(1));
    editor = addPhotoToEditor(editor, photo(2));
    editor = editDocument(editor, (doc) => deleteLayers(doc, ['l1', 'l2']));
    expect(docPhotoIds(editor.history.present).size).toBe(0);
    expect([...usedPhotoIds(editor.history)].sort()).toEqual(['p1', 'p2']);
    editor = undoEditor(undoEditor(editor));
    expect([...usedPhotoIds(editor.history)].sort()).toEqual(['p1', 'p2']);
    expect(docPhotoIds(editor.history.present).size).toBe(1);
  });
});

describe('a deleted photo comes back with undo', () => {
  it('keeps the picture in use after a delete, and brings the layer back', () => {
    let editor = addPhotoToEditor(createEditor(), photo(1));
    const added = editor.history.present;
    editor = editDocument(editor, (doc) => deleteLayers(doc, ['l1']));
    expect(editor.history.present.layers).toHaveLength(0);
    // Nothing in the document uses p1 any more, but undo can bring it back, so it must not be released.
    expect(usedPhotoIds(editor.history).has('p1')).toBe(true);
    editor = undoEditor(editor);
    expect(editor.history.present).toBe(added);
    expect(editor.history.present.layers.map((layer) => layer.photoId)).toEqual(['p1']);
    expect(usedPhotoIds(editor.history).has('p1')).toBe(true);
  });

  it('lets the picture go once the delete is too old to undo', () => {
    let editor = addPhotoToEditor(createEditor(), photo(1));
    editor = editDocument(editor, (doc) => deleteLayers(doc, ['l1']));
    for (let step = 0; step < 105; step += 1) {
      const color = step % 2 === 0 ? '#111111' : '#222222';
      editor = editDocument(editor, (doc) => updateBackground(doc, { kind: 'solid', color }));
    }
    expect(usedPhotoIds(editor.history).has('p1')).toBe(false);
  });

  it('keeps a picture another layer still uses', () => {
    let editor = addPhotoToEditor(createEditor(), photo(1));
    editor = editDocument(editor, (doc) => duplicateLayers(doc, ['l1']).doc);
    editor = editDocument(editor, (doc) => deleteLayers(doc, ['l1']));
    expect([...docPhotoIds(editor.history.present)]).toEqual(['p1']);
  });
});

describe('pruning the history to bound memory', () => {
  function historyWithPictures(count: number) {
    let history = createHistory(createDocument());
    for (let index = 1; index <= count; index += 1) history = commit(history, addPhotoLayer(history.present, photo(index)).doc);
    return history;
  }

  it('leaves a history alone while it needs few enough pictures', () => {
    const history = historyWithPictures(5);
    const pruned = pruneHistoryForPhotos(history, 10);
    expect(pruned.dropped).toBe(0);
    expect(pruned.history).toBe(history);
    expect(pruneHistoryForPhotos(history, 5).dropped).toBe(0);
  });

  it('drops the oldest undo steps until the pictures fit', () => {
    const history = historyWithPictures(5);
    // Delete four of the five photos: the present needs one picture, but every older step still needs some of the others.
    const deleted = commit(history, deleteLayers(history.present, ['l1', 'l2', 'l3', 'l4']));
    expect(usedPhotoIds(deleted).size).toBe(5);
    const result = pruneHistoryForPhotos(deleted, 1);
    // Every older step has p1, so none can stay: all six go, and only the picture the document uses remains.
    expect(result.dropped).toBe(6);
    expect(result.history.past).toHaveLength(0);
    expect([...usedPhotoIds(result.history)]).toEqual(['p5']);
    expect(result.history.present.layers.map((layer) => layer.id)).toEqual(['l5']);
  });

  it('drops only as many steps as it must', () => {
    const history = historyWithPictures(5);
    // The present needs five pictures; the cap is five, so the undo steps (which need fewer) all stay.
    const result = pruneHistoryForPhotos(history, 5);
    expect(result.dropped).toBe(0);
    expect(result.history.past).toHaveLength(5);
  });

  it('drops the furthest redo steps when undo steps are not enough', () => {
    let history = historyWithPictures(4);
    history = undo(undo(undo(history)));
    expect(history.future).toHaveLength(3);
    const result = pruneHistoryForPhotos(history, 1);
    expect(usedPhotoIds(result.history).size).toBeLessThanOrEqual(1);
    expect(result.history.future.length).toBeLessThan(3);
  });

  it('cannot go below what the present needs', () => {
    const history = historyWithPictures(3);
    const result = pruneHistoryForPhotos(history, 1);
    expect(docPhotoIds(result.history.present).size).toBe(3);
    expect(result.history.past).toHaveLength(0);
  });

  it('keeps pictures bounded when photos are added and deleted over and over', () => {
    let editor = createEditor();
    let next = 1;
    for (let index = 0; index < MAX_PHOTOS; index += 1) editor = addPhotoToEditor(editor, photo(next++));
    expect(editor.history.present.layers).toHaveLength(MAX_PHOTOS);
    for (let round = 0; round < 20; round += 1) {
      const doomed = must(editor.history.present.layers[0]).id;
      editor = editDocument(editor, (doc) => deleteLayers(doc, [doomed]));
      editor = addPhotoToEditor(editor, photo(next++));
      expect(usedPhotoIds(editor.history).size).toBeLessThanOrEqual(MAX_PICTURES);
    }
    expect(editor.history.present.layers).toHaveLength(MAX_PHOTOS);
    expect(editor.cleared).toBeGreaterThan(0);
  });

  it('does not prune at the default limit while the collage is small', () => {
    let editor = createEditor();
    for (let index = 1; index <= 10; index += 1) editor = addPhotoToEditor(editor, photo(index));
    expect(editor.cleared).toBe(0);
    expect(editor.history.past).toHaveLength(10);
  });
});

describe('the editor state', () => {
  it('starts empty', () => {
    const editor = createEditor();
    expect(editor.history.present).toEqual(createDocument());
    expect(editor.selection).toEqual([]);
    expect(editor.cleared).toBe(0);
    expect(editor.picturesSeen).toBe(0);
  });

  it('numbers pictures in order and reads the number back', () => {
    expect(pictureId(7)).toBe('p7');
    expect(pictureNumber('p7')).toBe(7);
    expect(pictureNumber('p0012')).toBe(12);
    for (const id of ['', 'x7', 'p', 'p-1', 'p1a', '7']) expect(pictureNumber(id)).toBe(0);
  });

  it('remembers the highest picture number an edit has used', () => {
    let editor = addPhotoToEditor(createEditor(), photo(3));
    expect(editor.picturesSeen).toBe(3);
    editor = addPhotoToEditor(editor, photo(2));
    expect(editor.picturesSeen).toBe(3);
    editor = addPhotoToEditor(editor, photo(9));
    expect(editor.picturesSeen).toBe(9);
    // Undo does not forget it: the picture may still be needed by redo.
    expect(undoEditor(editor).picturesSeen).toBe(9);
  });

  it('adds a photo as one undo step and selects it', () => {
    const editor = addPhotoToEditor(createEditor(), photo(1));
    expect(editor.selection).toEqual(['l1']);
    expect(editor.history.past).toHaveLength(1);
    const second = addPhotoToEditor(editor, photo(2));
    expect(second.selection).toEqual(['l2']);
    expect(undoEditor(second).history.present.layers).toHaveLength(1);
  });

  it('refuses a photo at the cap and changes only the highest picture number, so its picture can be released', () => {
    let editor = createEditor();
    for (let index = 1; index <= MAX_PHOTOS; index += 1) editor = addPhotoToEditor(editor, photo(index));
    const refused = addPhotoToEditor(editor, photo(99));
    expect(refused.history).toBe(editor.history);
    expect(refused.selection).toBe(editor.selection);
    expect(refused.picturesSeen).toBe(99);
    expect(addPhotoToEditor(refused, photo(99))).toBe(refused);
    expect(addPhotoToEditor(editor, photo(1))).toBe(editor);
  });

  it('merges a run of edits with the same key into one step, until the run is ended', () => {
    let editor = addPhotoToEditor(createEditor(), photo(1));
    const steps = editor.history.past.length;
    for (const x of [5, 10, 15]) editor = editDocument(editor, (doc) => updateLayer(doc, 'l1', { x }), 'move:l1');
    expect(editor.history.past).toHaveLength(steps + 1);
    expect(layerOf(editor.history.present, 'l1').x).toBe(15);
    editor = endEditRun(editor);
    editor = editDocument(editor, (doc) => updateLayer(doc, 'l1', { x: 20 }), 'move:l1');
    expect(editor.history.past).toHaveLength(steps + 2);
    expect(endEditRun(createEditor())).toEqual(createEditor());
    const ended = endEditRun(editor);
    expect(endEditRun(ended)).toBe(ended);
  });

  it('returns the same editor when an edit changes nothing', () => {
    const editor = addPhotoToEditor(createEditor(), photo(1));
    expect(editDocument(editor, (doc) => doc)).toBe(editor);
    expect(editDocument(editor, (doc) => updateLayer(doc, 'l1', { opacity: 100 }))).toBe(editor);
  });

  it('drops a selection that no longer exists after a delete, an undo or a redo', () => {
    let editor = addPhotoToEditor(addPhotoToEditor(createEditor(), photo(1)), photo(2));
    editor = { ...editor, selection: ['l1', 'l2'] };
    editor = editDocument(editor, (doc) => deleteLayers(doc, ['l2']));
    expect(editor.selection).toEqual(['l1']);
    editor = undoEditor(editor);
    expect(editor.selection).toEqual(['l1']);
    editor = undoEditor(editor);
    expect(editor.selection).toEqual(['l1']);
    editor = undoEditor(editor);
    expect(editor.selection).toEqual([]);
    editor = redoEditor(editor);
    expect(editor.selection).toEqual([]);
    expect(undoEditor(createEditor())).toEqual(createEditor());
    expect(redoEditor(createEditor())).toEqual(createEditor());
  });
});
