// Text to Image: the only file that touches canvas, fonts and the clipboard. It draws the document that
// logic.ts describes, in canvas units, at any scale, and turns it into a picture file.
import { ensureFonts } from './fonts';
import {
  backgroundImageProblem,
  drawableLayers,
  effectiveWeight,
  exportFormat,
  fontCss,
  gradientLine,
  imageFitRect,
  layoutLayer,
  planExport,
  resolveCanvasSize,
  sniffImageSize,
  splitGraphemes,
  type CanvasSize,
  type Doc,
  type ExportFormat,
  type ExportScale,
  type Fill,
  type FontId,
  type Measure,
  type MeasureFont,
  type TextLayer,
  type TextLayout,
} from './logic';

export interface BackgroundPicture {
  bitmap: ImageBitmap;
  width: number;
  height: number;
}

export interface Scene {
  size: CanvasSize;
  layouts: Map<string, TextLayout>;
}

// ---------------------------------------------------------------------------------------------
// Measuring
// ---------------------------------------------------------------------------------------------

let measureContext: CanvasRenderingContext2D | null = null;

function sharedContext(): CanvasRenderingContext2D | null {
  if (measureContext) return measureContext;
  const canvas = document.createElement('canvas');
  measureContext = canvas.getContext('2d');
  return measureContext;
}

function advance(ctx: CanvasRenderingContext2D, text: string, letterSpacing: number): number {
  if (text === '') return 0;
  const base = ctx.measureText(text).width;
  return letterSpacing === 0 ? base : base + letterSpacing * splitGraphemes(text).length;
}

/** A measuring function for logic.ts layout, using the page's real fonts. */
export function createMeasurer(): Measure {
  return (text: string, font: MeasureFont) => {
    const ctx = sharedContext();
    if (!ctx) return text.length * font.size * 0.55;
    ctx.font = fontCss(font);
    return advance(ctx, text, font.letterSpacing);
  };
}

export function buildScene(doc: Doc, measure: Measure): Scene {
  const layouts = new Map<string, TextLayout>();
  for (const layer of doc.layers) layouts.set(layer.id, layoutLayer(layer, measure));
  return { size: resolveCanvasSize(doc, layouts), layouts };
}

export async function ensureDocumentFonts(doc: Doc): Promise<FontId[]> {
  return ensureFonts(drawableLayers(doc).map((layer) => layer.fontId));
}

// ---------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------

function roundedRectPath(ctx: CanvasRenderingContext2D, width: number, height: number, radius: number): void {
  const r = Math.min(Math.max(radius, 0), width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(width - r, 0);
  ctx.arcTo(width, 0, width, r, r);
  ctx.lineTo(width, height - r);
  ctx.arcTo(width, height, width - r, height, r);
  ctx.lineTo(r, height);
  ctx.arcTo(0, height, 0, height - r, r);
  ctx.lineTo(0, r);
  ctx.arcTo(0, 0, r, 0, r);
  ctx.closePath();
}

function makeGradient(ctx: CanvasRenderingContext2D, centreX: number, centreY: number, width: number, height: number, from: string, to: string, angle: number): CanvasGradient {
  const line = gradientLine(width, height, angle);
  const gradient = ctx.createLinearGradient(centreX + line.x0, centreY + line.y0, centreX + line.x1, centreY + line.y1);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  return gradient;
}

function fillStyleFor(ctx: CanvasRenderingContext2D, fill: Fill, layout: TextLayout): string | CanvasGradient {
  if (fill.kind === 'solid') return fill.color;
  return makeGradient(ctx, 0, 0, layout.width, layout.height, fill.from, fill.to, fill.angle);
}

function drawBackground(ctx: CanvasRenderingContext2D, doc: Doc, size: CanvasSize, picture: BackgroundPicture | null): void {
  const bg = doc.background;
  switch (bg.kind) {
    case 'solid':
      ctx.fillStyle = bg.color;
      ctx.fillRect(0, 0, size.width, size.height);
      break;
    case 'gradient':
      ctx.fillStyle = makeGradient(ctx, size.width / 2, size.height / 2, size.width, size.height, bg.from, bg.to, bg.angle);
      ctx.fillRect(0, 0, size.width, size.height);
      break;
    case 'image': {
      ctx.fillStyle = bg.color;
      ctx.fillRect(0, 0, size.width, size.height);
      if (picture) {
        const rect = imageFitRect(picture.width, picture.height, size.width, size.height, bg.fit);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(picture.bitmap, rect.x, rect.y, rect.width, rect.height);
      }
      break;
    }
    case 'transparent':
      break;
  }
}

/** Draws one line; with letter spacing each character is placed by hand (kerning pairs are lost, spacing is exact). */
function drawLine(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, letterSpacing: number, mode: 'fill' | 'stroke'): void {
  if (text === '') return;
  const paint = (piece: string, px: number) => (mode === 'fill' ? ctx.fillText(piece, px, y) : ctx.strokeText(piece, px, y));
  if (letterSpacing === 0) {
    paint(text, x);
    return;
  }
  let cursor = x;
  for (const grapheme of splitGraphemes(text)) {
    paint(grapheme, cursor);
    cursor += ctx.measureText(grapheme).width + letterSpacing;
  }
}

function paintLayer(ctx: CanvasRenderingContext2D, layer: TextLayer, layout: TextLayout, size: CanvasSize, scale: number): void {
  ctx.save();
  ctx.translate(size.width / 2 + layer.x, size.height / 2 + layer.y);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.font = fontCss({ fontId: layer.fontId, weight: effectiveWeight(layer.fontId, layer.weight), size: layer.size });
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const boxLeft = -layout.width / 2;
  const boxRight = layout.width / 2;
  const top = -layout.height / 2;
  const placed = layout.lines.map((line, index) => {
    const width = advance(ctx, line, layer.letterSpacing);
    const x = layer.align === 'left' ? boxLeft : layer.align === 'right' ? boxRight - width : -width / 2;
    return { line, x, y: top + (index + 0.5) * layout.lineHeightPx };
  });

  const setShadow = () => {
    if (!layer.shadow.enabled) return;
    // shadowBlur and the offsets are in device pixels, not canvas units, so they are scaled by hand.
    ctx.shadowColor = layer.shadow.color;
    ctx.shadowBlur = layer.shadow.blur * scale;
    ctx.shadowOffsetX = layer.shadow.offsetX * scale;
    ctx.shadowOffsetY = layer.shadow.offsetY * scale;
  };
  const clearShadow = () => {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  };

  const hasOutline = layer.outline.enabled && layer.outline.width > 0;
  if (hasOutline) {
    // The stroke is centred on the glyph edge; doubling it leaves `width` outside the letters once the fill covers the inside.
    ctx.lineWidth = layer.outline.width * 2;
    ctx.strokeStyle = layer.outline.color;
    setShadow();
    for (const item of placed) drawLine(ctx, item.line, item.x, item.y, layer.letterSpacing, 'stroke');
    clearShadow();
  }
  ctx.fillStyle = fillStyleFor(ctx, layer.fill, layout);
  if (!hasOutline) setShadow();
  for (const item of placed) drawLine(ctx, item.line, item.x, item.y, layer.letterSpacing, 'fill');
  clearShadow();
  ctx.restore();
}

export interface DrawOptions {
  /** Device pixels per canvas unit (1 for the 1× size, 2 or 3 for exports, smaller for the preview). */
  scale: number;
  picture: BackgroundPicture | null;
  /** When set, the picture is first filled with this colour (JPEG has no transparency). */
  flatten?: string | null;
}

/** Draws the whole document onto a context whose pixel size is `size × scale`. */
export function drawDocument(ctx: CanvasRenderingContext2D, doc: Doc, scene: Scene, options: DrawOptions): void {
  const { size } = scene;
  const scale = options.scale;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size.width * scale, size.height * scale);
  ctx.scale(scale, scale);
  if (options.flatten) {
    ctx.fillStyle = options.flatten;
    ctx.fillRect(0, 0, size.width, size.height);
  }
  ctx.save();
  if (doc.radius > 0) {
    roundedRectPath(ctx, size.width, size.height, doc.radius);
    ctx.clip();
  }
  drawBackground(ctx, doc, size, options.picture);

  let scratch: HTMLCanvasElement | null = null;
  for (const layer of drawableLayers(doc)) {
    const layout = scene.layouts.get(layer.id);
    if (!layout) continue;
    if (layer.opacity >= 100) {
      paintLayer(ctx, layer, layout, size, scale);
      continue;
    }
    // Outline, fill and shadow must fade as one shape, so the layer is painted opaque on a scratch canvas first.
    scratch ??= document.createElement('canvas');
    if (scratch.width !== ctx.canvas.width || scratch.height !== ctx.canvas.height) {
      scratch.width = ctx.canvas.width;
      scratch.height = ctx.canvas.height;
    }
    const sctx = scratch.getContext('2d');
    if (!sctx) continue;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, scratch.width, scratch.height);
    sctx.scale(scale, scale);
    paintLayer(sctx, layer, layout, size, scale);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
    ctx.drawImage(scratch, 0, 0);
    ctx.restore();
  }
  ctx.restore();
  ctx.restore();
  if (scratch) {
    scratch.width = 0;
    scratch.height = 0;
  }
}

// ---------------------------------------------------------------------------------------------
// Export and clipboard
// ---------------------------------------------------------------------------------------------

export interface ExportOptions {
  format: ExportFormat;
  scale: ExportScale;
  /** 0.5–1, used by JPEG and WebP. */
  quality: number;
  /** Colour behind a transparent design in a JPEG. */
  jpegBackground: string;
  picture: BackgroundPicture | null;
}

function toBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

/** Renders the document at full size and encodes it. Fonts are awaited first, so a font never falls back silently. */
export async function exportDocument(doc: Doc, options: ExportOptions): Promise<Blob> {
  const failed = await ensureDocumentFonts(doc);
  const measure = createMeasurer();
  const scene = buildScene(doc, measure);
  const plan = planExport(scene.size.width, scene.size.height, options.scale);
  if (!plan.ok) throw new Error(plan.message ?? 'The picture is too large to export.');
  if (failed.length > 0) throw new Error('A font could not be loaded, so the picture was not exported. Check your connection to this site and try again.');

  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot create a drawing surface.');
  const format = exportFormat(options.format);
  drawDocument(ctx, doc, scene, { scale: options.scale, picture: options.picture, flatten: format.id === 'jpeg' ? options.jpegBackground : null });
  const quality = Math.min(1, Math.max(0.5, options.quality));
  const blob = await toBlob(canvas, format.mime, quality);
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('The browser could not create the picture. Try a lower scale.');
  if (blob.type !== format.mime) throw new Error(`This browser cannot save ${format.label} files. Pick PNG or JPEG instead.`);
  return blob;
}

export function canCopyImage(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.clipboard?.write === 'function' && typeof ClipboardItem !== 'undefined';
}

/** Writes a PNG to the clipboard. The blob is passed as a promise, which Safari requires. */
export async function copyImageToClipboard(blob: Promise<Blob>): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!canCopyImage()) return { ok: false, message: 'This browser cannot copy pictures to the clipboard. Download the PNG instead.' };
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return { ok: true };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    return { ok: false, message: name === 'NotAllowedError' ? 'The browser did not allow copying. Click the page once and try again, or download the PNG.' : 'Copying the picture failed. Download the PNG instead.' };
  }
}

// ---------------------------------------------------------------------------------------------
// Background picture
// ---------------------------------------------------------------------------------------------

/** Checks the header first (size and pixel caps), then decodes. Throws an Error with a plain message. */
export async function decodeBackgroundPicture(file: File): Promise<BackgroundPicture> {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const header = sniffImageSize(head);
  const problem = backgroundImageProblem(file, header);
  if (problem) throw new Error(problem);
  try {
    const bitmap = await createImageBitmap(file);
    return { bitmap, width: bitmap.width, height: bitmap.height };
  } catch {
    throw new Error(`${file.name} could not be decoded. It may be damaged.`);
  }
}
