// Photo Collage: the file that touches the canvas. It draws the document that logic.ts describes, in canvas
// units, at any scale (the preview and the export are the same drawing), draws the crop view, and turns a
// collage into a picture file (the encoding and the clipboard are shared with Text to Image in
// @/lib/image-canvas, D72).
//
// The scale rule (D73): the context is scaled by `scale`, so every length in canvas units (frame, corner
// radius, border) grows with it. A canvas shadow's blur and offsets are NOT affected by the transform, so
// those are multiplied by hand (`effectLengths`). A 3× export is therefore the preview, only sharper.
import { gradientLine } from '@/lib/editor-maths';
import { encodeCanvas } from '@/lib/image-canvas';
import { exportFormat, planExport, type ExportFormat, type ExportScale } from '@/lib/image-export';
import type { CropViewLayout, Size } from './crop';
import { frameBounds, type Box } from './geometry';
import { drawableLayers, effectLengths, type Background, type Doc, type PhotoLayer } from './logic';
import type { PictureStore } from './store';

/** How far past the canvas a layer is drawn, at most, so that the shadow of an off-canvas part can still fall on the canvas. */
const MAX_BLEED = 512;

// ---------------------------------------------------------------------------------------------
// Paths and gradients
// ---------------------------------------------------------------------------------------------

/** The layer's shape, in its own axes (origin at the frame's centre, not rotated). */
function tracePath(ctx: CanvasRenderingContext2D, layer: PhotoLayer): void {
  const hw = layer.width / 2;
  const hh = layer.height / 2;
  ctx.beginPath();
  if (layer.shape === 'ellipse') {
    ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
  } else if (layer.shape === 'rounded') {
    const r = Math.min(Math.max(layer.radius, 0), hw, hh);
    ctx.moveTo(-hw + r, -hh);
    ctx.lineTo(hw - r, -hh);
    ctx.arcTo(hw, -hh, hw, -hh + r, r);
    ctx.lineTo(hw, hh - r);
    ctx.arcTo(hw, hh, hw - r, hh, r);
    ctx.lineTo(-hw + r, hh);
    ctx.arcTo(-hw, hh, -hw, hh - r, r);
    ctx.lineTo(-hw, -hh + r);
    ctx.arcTo(-hw, -hh, -hw + r, -hh, r);
  } else {
    ctx.rect(-hw, -hh, layer.width, layer.height);
  }
  ctx.closePath();
}

function makeGradient(ctx: CanvasRenderingContext2D, width: number, height: number, from: string, to: string, angle: number): CanvasGradient {
  const line = gradientLine(width, height, angle);
  const gradient = ctx.createLinearGradient(width / 2 + line.x0, height / 2 + line.y0, width / 2 + line.x1, height / 2 + line.y1);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  return gradient;
}

function drawBackground(ctx: CanvasRenderingContext2D, background: Background, width: number, height: number): void {
  switch (background.kind) {
    case 'solid':
      ctx.fillStyle = background.color;
      ctx.fillRect(0, 0, width, height);
      break;
    case 'gradient':
      ctx.fillStyle = makeGradient(ctx, width, height, background.from, background.to, background.angle);
      ctx.fillRect(0, 0, width, height);
      break;
    case 'transparent':
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// One photo
// ---------------------------------------------------------------------------------------------

/** Moves the origin to the frame's centre and turns the axes by its rotation (D50: offsets from the canvas centre, clockwise). */
function placeFrame(ctx: CanvasRenderingContext2D, layer: PhotoLayer, canvasWidth: number, canvasHeight: number): void {
  ctx.translate(canvasWidth / 2 + layer.x, canvasHeight / 2 + layer.y);
  ctx.rotate((layer.rotation * Math.PI) / 180);
}

/** The photo's visible part, clipped to its shape, then its border (inside the shape). The transform is already placed. */
function paintBody(ctx: CanvasRenderingContext2D, layer: PhotoLayer, bitmap: ImageBitmap): void {
  const { crop } = layer;
  ctx.save();
  tracePath(ctx, layer);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.save();
  if (layer.flipX || layer.flipY) ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
  ctx.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
  ctx.restore();
  if (layer.border.width > 0) {
    // The stroke is centred on the edge and the clip keeps only its inner half, so doubling it leaves `width` inside.
    ctx.lineWidth = layer.border.width * 2;
    ctx.strokeStyle = layer.border.color;
    tracePath(ctx, layer);
    ctx.stroke();
  }
  ctx.restore();
}

export interface LayerWindow {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The part of the canvas, in device pixels, a layer needs on the scratch surface: its bounds (plus one pixel
 * for antialiasing) inside the canvas widened by `reach` on every side. Null when nothing of it can show.
 */
export function layerWindow(bounds: Box, canvasWidth: number, canvasHeight: number, reach: number): LayerWindow | null {
  const left = Math.max(Math.floor(bounds.minX) - 1, Math.floor(0 - reach));
  const top = Math.max(Math.floor(bounds.minY) - 1, Math.floor(0 - reach));
  const right = Math.min(Math.ceil(bounds.maxX) + 1, Math.ceil(canvasWidth + reach));
  const bottom = Math.min(Math.ceil(bounds.maxY) + 1, Math.ceil(canvasHeight + reach));
  if (!(right > left) || !(bottom > top)) return null;
  return { left, top, width: right - left, height: bottom - top };
}

// ---------------------------------------------------------------------------------------------
// The whole collage
// ---------------------------------------------------------------------------------------------

export interface DrawOptions {
  /** Device pixels per canvas unit: 1 for the 1× size, 2 or 3 for exports, anything for the preview. */
  scale: number;
  /** When set, the picture is first filled with this colour (JPEG has no transparency). */
  flatten?: string | null;
}

export interface Painter {
  /** Draws the whole document onto a context whose pixel size is `doc.size × scale`. */
  draw: (ctx: CanvasRenderingContext2D, doc: Doc, store: PictureStore, options: DrawOptions) => void;
  /** Frees the scratch surface. Drawing again afterwards makes a new one. */
  release: () => void;
}

/**
 * A painter keeps one scratch surface, grown as needed and reused for every layer that is faded or has a
 * shadow (the photo, its border and its shadow must fade as one shape, so it is drawn opaque first).
 */
export function createPainter(): Painter {
  let scratch: HTMLCanvasElement | null = null;

  function surface(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
    scratch ??= document.createElement('canvas');
    if (scratch.width < width || scratch.height < height) {
      scratch.width = Math.max(scratch.width, width);
      scratch.height = Math.max(scratch.height, height);
    }
    const context = scratch.getContext('2d');
    return context ? { canvas: scratch, context } : null;
  }

  function paintLayer(ctx: CanvasRenderingContext2D, layer: PhotoLayer, bitmap: ImageBitmap, doc: Doc, scale: number): void {
    const { width, height } = doc.size;
    const faded = layer.opacity < 100;
    if (!faded && !layer.shadow.enabled) {
      ctx.save();
      placeFrame(ctx, layer, width, height);
      paintBody(ctx, layer, bitmap);
      ctx.restore();
      return;
    }
    const lengths = effectLengths(layer, scale);
    const bounds = frameBounds(layer);
    const reach = layer.shadow.enabled ? Math.min(MAX_BLEED, Math.ceil(Math.max(Math.abs(lengths.shadowOffsetX), Math.abs(lengths.shadowOffsetY)) + lengths.shadowBlur * 1.5)) : 0;
    const area = layerWindow(
      { minX: (bounds.minX + width / 2) * scale, minY: (bounds.minY + height / 2) * scale, maxX: (bounds.maxX + width / 2) * scale, maxY: (bounds.maxY + height / 2) * scale },
      width * scale,
      height * scale,
      reach,
    );
    if (!area) return;
    const target = surface(area.width, area.height);
    if (!target) return;
    const { canvas, context } = target;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, area.width, area.height);
    context.setTransform(scale, 0, 0, scale, -area.left, -area.top);
    placeFrame(context, layer, width, height);
    paintBody(context, layer, bitmap);
    // The scratch is copied at whole device pixels, so nothing is resampled; the shadow comes from its real shape.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
    if (layer.shadow.enabled) {
      ctx.shadowColor = layer.shadow.color;
      ctx.shadowBlur = lengths.shadowBlur;
      ctx.shadowOffsetX = lengths.shadowOffsetX;
      ctx.shadowOffsetY = lengths.shadowOffsetY;
    }
    ctx.drawImage(canvas, 0, 0, area.width, area.height, area.left, area.top, area.width, area.height);
    ctx.restore();
  }

  return {
    draw(ctx, doc, store, options) {
      const { width, height } = doc.size;
      const scale = options.scale;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width * scale, height * scale);
      if (options.flatten) {
        ctx.fillStyle = options.flatten;
        ctx.fillRect(0, 0, width * scale, height * scale);
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawBackground(ctx, doc.background, width, height);
      for (const layer of drawableLayers(doc)) {
        const picture = store.get(layer.photoId);
        // A picture that was released (its bitmap is closed, width 0) cannot be drawn; the layer is skipped rather than failing the frame.
        if (!picture || picture.bitmap.width === 0) continue;
        paintLayer(ctx, layer, picture.bitmap, doc, scale);
      }
      ctx.restore();
    },
    release() {
      if (!scratch) return;
      scratch.width = 0;
      scratch.height = 0;
      scratch = null;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The crop view
// ---------------------------------------------------------------------------------------------

/**
 * Draws the whole photo dimmed and the part inside the crop window at full brightness, so the user sees
 * what is cut away. `layout` is `cropViewLayout`; sizes are in CSS pixels and `pixelRatio` makes it sharp.
 */
export function drawCropView(ctx: CanvasRenderingContext2D, bitmap: ImageBitmap, layout: CropViewLayout, viewport: Size, pixelRatio: number): void {
  const { photo, window } = layout;
  ctx.save();
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  if (bitmap.width === 0) {
    ctx.restore();
    return;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, photo.x, photo.y, photo.width, photo.height);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillRect(0, 0, viewport.width, viewport.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(window.x, window.y, window.width, window.height);
  ctx.clip();
  ctx.drawImage(bitmap, photo.x, photo.y, photo.width, photo.height);
  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------

export interface ExportOptions {
  format: ExportFormat;
  scale: ExportScale;
  /** 0.5–1, used by JPEG and WebP. */
  quality: number;
  /** Colour behind a transparent collage in a JPEG. */
  jpegBackground: string;
}

/**
 * Renders the collage at full size and encodes it. The picture is made from the canvas alone, so it carries
 * no camera, location or edit data. Throws an Error with a plain message when it cannot be exported.
 */
export async function exportCollage(doc: Doc, store: PictureStore, options: ExportOptions): Promise<Blob> {
  const plan = planExport(doc.size.width, doc.size.height, options.scale);
  if (!plan.ok) throw new Error(plan.message ?? 'The picture is too large to export.');
  if (drawableLayers(doc).some((layer) => !store.get(layer.photoId) || store.get(layer.photoId)?.bitmap.width === 0)) {
    throw new Error('A photo is no longer in memory, so the picture was not exported. Add that photo again.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot create a drawing surface.');
  const painter = createPainter();
  try {
    painter.draw(ctx, doc, store, { scale: options.scale, flatten: exportFormat(options.format).id === 'jpeg' ? options.jpegBackground : null });
  } catch (error) {
    canvas.width = 0;
    canvas.height = 0;
    throw error;
  } finally {
    painter.release();
  }
  return encodeCanvas(canvas, options.format, options.quality);
}
