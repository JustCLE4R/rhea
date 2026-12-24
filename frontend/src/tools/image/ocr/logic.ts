/**
 * Pure logic for the OCR tool: options, limits, input checks, canvas planning, the areas drawn on
 * an image (D76), pixel preprocessing, indentation rebuild, code normalisation, page ranges and summaries.
 *
 * No React, no DOM, and no tesseract.js / pdfjs imports (those live in `ocr.ts`), so every
 * function here runs in milliseconds under Vitest. Every function tolerates empty and
 * malformed input and never throws.
 */

// ---------------------------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------------------------

export type OcrLanguage = 'eng' | 'ind' | 'eng+ind';
export type OcrMode = 'text' | 'code';
export type InvertSetting = 'auto' | 'on' | 'off';
export type UpscaleSetting = 'auto' | 'off' | '2' | '3';

export interface PreprocessSettings {
  grayscale: boolean;
  /** Stretch the 1st–99th luminance percentile to the full range. */
  contrast: boolean;
  invert: InvertSetting;
  upscale: UpscaleSetting;
}

export const OCR_LANGUAGE_OPTIONS: readonly { value: OcrLanguage; label: string }[] = [
  { value: 'eng', label: 'English' },
  { value: 'ind', label: 'Indonesian' },
  { value: 'eng+ind', label: 'English + Indonesian' },
];

export const OCR_MODE_OPTIONS: readonly { value: OcrMode; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'code', label: 'Code' },
];

export const INVERT_OPTIONS: readonly { value: InvertSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'on', label: 'Always' },
  { value: 'off', label: 'Never' },
];

export const UPSCALE_OPTIONS: readonly { value: UpscaleSetting; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'off', label: 'Off' },
  { value: '2', label: '2×' },
  { value: '3', label: '3×' },
];

export const DEFAULT_LANGUAGE: OcrLanguage = 'eng';
export const DEFAULT_MODE: OcrMode = 'text';

export const DEFAULT_PREPROCESS: PreprocessSettings = {
  grayscale: true,
  contrast: true,
  invert: 'auto',
  upscale: 'auto',
};

/** Tesseract language codes for a language option. Unknown values fall back to English. */
export function languageCodes(language: string): string[] {
  const codes = String(language)
    .split('+')
    .filter((code) => code === 'eng' || code === 'ind');
  return codes.length > 0 ? [...new Set(codes)] : ['eng'];
}

// ---------------------------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------------------------

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_BYTES = 50 * 1024 * 1024;
/** Decoded size of the source image. A 48 MP phone photo passes; decompression bombs do not. */
export const MAX_SOURCE_PIXELS = 50_000_000;
/** The working canvas never exceeds these, after any upscale or downscale. */
export const MAX_CANVAS_SIDE = 4096;
export const MAX_CANVAS_PIXELS = 16_000_000;
export const MAX_PAGES_PER_RUN = 50;
/** Page mean confidence (0–100) below this is flagged in the summary. */
export const LOW_CONFIDENCE_THRESHOLD = 60;
/** A PDF page whose text layer has fewer non-space characters than this is OCR'd instead. */
export const MIN_TEXT_LAYER_CHARS = 20;
/** Longest edge, in pixels, that a PDF page is rendered to before OCR. */
export const PDF_RENDER_MAX_DIMENSION = 2400;

// ---------------------------------------------------------------------------------------------
// Input checks
// ---------------------------------------------------------------------------------------------

export type InputKind = 'image' | 'pdf';

export const ACCEPTED_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/bmp',
  'image/gif',
  'application/pdf',
].join(',');

const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/x-ms-bmp', 'image/gif']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif']);

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

/** Decides whether a file is an image, a PDF or unsupported. A non-empty MIME type wins over the extension. */
export function classifyFile(file: { name?: string; type?: string }): InputKind | null {
  const type = (file.type ?? '').toLowerCase().trim();
  const extension = extensionOf(file.name ?? '');
  if (type !== '') {
    if (type === 'application/pdf') return 'pdf';
    return IMAGE_MIME.has(type) ? 'image' : null;
  }
  if (extension === 'pdf') return 'pdf';
  return IMAGE_EXTENSIONS.has(extension) ? 'image' : null;
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

/** Plain-words problem with a picked file, or `null` when it is fine to continue. */
export function fileProblem(file: { name?: string; type?: string; size?: number }): string | null {
  const name = file.name && file.name !== '' ? file.name : 'This file';
  const kind = classifyFile(file);
  if (kind === null) {
    return `${name} is not a supported file. Use a PNG, JPEG, WebP, BMP or GIF image, or a PDF.`;
  }
  const size = typeof file.size === 'number' && Number.isFinite(file.size) ? file.size : 0;
  if (size <= 0) return `${name} is empty.`;
  const limit = kind === 'pdf' ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;
  if (size > limit) {
    return `${name} is ${megabytes(size)}. The limit for ${kind === 'pdf' ? 'PDFs' : 'images'} is ${megabytes(limit)}.`;
  }
  return null;
}

export function hasPdfMagic(bytes: ArrayLike<number>): boolean {
  // "%PDF-" may be preceded by a few bytes of junk, but the spec allows only the first 1024.
  const limit = Math.min(bytes.length, 1024) - 4;
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) {
      return true;
    }
  }
  return false;
}

export type ImageFormat = 'png' | 'jpeg' | 'gif' | 'bmp' | 'webp';

export interface ImageHeader {
  format: ImageFormat;
  width: number;
  height: number;
}

const u16le = (b: ArrayLike<number>, i: number): number => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const u16be = (b: ArrayLike<number>, i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u24le = (b: ArrayLike<number>, i: number): number => u16le(b, i) | ((b[i + 2] ?? 0) << 16);
const u32le = (b: ArrayLike<number>, i: number): number => (u16le(b, i) | (u16le(b, i + 2) << 16)) >>> 0;
const u32be = (b: ArrayLike<number>, i: number): number => ((u16be(b, i) << 16) | u16be(b, i + 2)) >>> 0;
const ascii = (b: ArrayLike<number>, i: number, length: number): string =>
  String.fromCharCode(...Array.from({ length }, (_, k) => b[i + k] ?? 0));

const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegSize(b: ArrayLike<number>): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i += 1; // fill bytes
    const marker = b[i + 1] ?? 0;
    if (JPEG_SOF.has(marker)) return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2; // standalone markers carry no length
    } else {
      const length = u16be(b, i + 2);
      if (length < 2) return null;
      i += 2 + length;
    }
  }
  return null;
}

function webpSize(b: ArrayLike<number>): { width: number; height: number } | null {
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  if (chunk === 'VP8L' && b.length >= 25 && b[20] === 0x2f) {
    const bits = u32le(b, 21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X' && b.length >= 30) {
    return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  }
  return null;
}

/**
 * Reads the format and pixel size from the first bytes of an image, without decoding it.
 * Returns `null` when the bytes are not a PNG, JPEG, GIF, BMP or WebP with a readable header,
 * so a huge or fake image can be refused before the browser allocates memory for it.
 */
export function sniffImage(bytes: ArrayLike<number>): ImageHeader | null {
  if (!bytes || bytes.length < 12) return null;
  let format: ImageFormat | null = null;
  let size: { width: number; height: number } | null = null;

  if (u32be(bytes, 0) === 0x89504e47 && u32be(bytes, 4) === 0x0d0a1a0a && bytes.length >= 24) {
    format = 'png';
    size = { width: u32be(bytes, 16), height: u32be(bytes, 20) };
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    format = 'jpeg';
    size = jpegSize(bytes);
  } else if (ascii(bytes, 0, 3) === 'GIF' && bytes.length >= 10) {
    format = 'gif';
    size = { width: u16le(bytes, 6), height: u16le(bytes, 8) };
  } else if (bytes[0] === 0x42 && bytes[1] === 0x4d && bytes.length >= 26) {
    format = 'bmp';
    size =
      u32le(bytes, 14) === 12
        ? { width: u16le(bytes, 18), height: u16le(bytes, 20) }
        : { width: u32le(bytes, 18) | 0, height: Math.abs(u32le(bytes, 22) | 0) };
  } else if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    format = 'webp';
    size = webpSize(bytes);
  }

  if (!format || !size) return null;
  const width = Math.abs(size.width);
  const height = Math.abs(size.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return null;
  return { format, width, height };
}

/** Message for an unreadable or oversized image header, or `null` when the image is fine to decode. */
export function imageHeaderProblem(header: ImageHeader | null, name = 'This file'): string | null {
  if (!header) return `${name} could not be read as an image. It may be damaged or in an unsupported format.`;
  const pixels = header.width * header.height;
  if (pixels > MAX_SOURCE_PIXELS) {
    return `${name} is ${header.width} × ${header.height} pixels (${(pixels / 1_000_000).toFixed(1)} MP). The limit is ${MAX_SOURCE_PIXELS / 1_000_000} MP; shrink it first.`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Canvas planning (upscale / downscale)
// ---------------------------------------------------------------------------------------------

export interface CanvasPlan {
  width: number;
  height: number;
  /** Final size relative to the source: above 1 is an upscale, below 1 a downscale to fit the caps. */
  factor: number;
}

/** The upscale factor "Auto" wants: small images are enlarged toward ~2000 px, in steps of 0.5, up to 3×. */
export function autoUpscaleFactor(longSide: number): number {
  if (!Number.isFinite(longSide) || longSide <= 0 || longSide > 1600) return 1;
  const wanted = Math.round((2000 / longSide) * 2) / 2;
  return Math.min(3, Math.max(1, wanted));
}

/**
 * Size of the working canvas for a source of `width × height`. The requested upscale is applied
 * first, then reduced as far as needed to respect `MAX_CANVAS_SIDE` and `MAX_CANVAS_PIXELS`.
 * Returns `null` for a source without a usable size.
 */
export function planCanvas(width: number, height: number, upscale: UpscaleSetting = 'auto'): CanvasPlan | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return null;
  const longSide = Math.max(width, height);
  const requested =
    upscale === 'off' ? 1 : upscale === '2' ? 2 : upscale === '3' ? 3 : autoUpscaleFactor(longSide);
  const factor = Math.min(requested, MAX_CANVAS_SIDE / longSide, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
  return {
    width: Math.max(1, Math.floor(width * factor)),
    height: Math.max(1, Math.floor(height * factor)),
    factor,
  };
}

// ---------------------------------------------------------------------------------------------
// Areas: the parts of an image to read (D76)
// ---------------------------------------------------------------------------------------------
// The user draws boxes on the preview and only those are read. The image is never cut: an area is a
// rectangle in the picture's own pixels, so the preview's size, the window or the zoom never move it.

/** The most areas one image can have. The 11th cannot be drawn. */
export const MAX_AREAS = 10;
/** An area narrower or shorter than this many image pixels is not kept. */
export const MIN_AREA_SIZE = 8;

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** A rectangle on the picture, in the picture's own pixels (the upright picture the preview shows). */
export interface AreaRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * An area the user drew. `id` only tells one box from another while the list changes; the number the
 * user sees is the area's place in the list, so deleting one renumbers the rest.
 */
export interface OcrArea extends AreaRect {
  id: number;
}

export type AreaHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

/** Why an area was not added: too many already, too small, or a picture that cannot hold one at all. */
export type AreaProblem = 'limit' | 'too-small' | 'image-too-small';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** True for a width and a height that are both finite and above zero. */
function hasSize(size: Size | null | undefined): size is Size {
  return !!size && isFiniteNumber(size.width) && isFiniteNumber(size.height) && size.width > 0 && size.height > 0;
}

/** True when the picture is big enough to hold even the smallest area. */
export function canHoldAreas(image: Size | null | undefined): image is Size {
  return hasSize(image) && image.width >= MIN_AREA_SIZE && image.height >= MIN_AREA_SIZE;
}

/**
 * A point in the preview, measured in preview pixels from its top-left corner, as a point on the picture
 * in image pixels. The same spot is the same image pixel at any preview size. A point outside the
 * preview lands on its nearest edge. `null` when a size is unusable (zero, negative, NaN) or the point
 * is not a number.
 */
export function previewToImagePoint(point: Point, preview: Size, image: Size): Point | null {
  if (!hasSize(preview) || !hasSize(image) || !point || !isFiniteNumber(point.x) || !isFiniteNumber(point.y)) return null;
  return {
    x: clamp((point.x / preview.width) * image.width, 0, image.width),
    y: clamp((point.y / preview.height) * image.height, 0, image.height),
  };
}

/**
 * The rectangle as a valid area: whole pixels, clamped to the picture. `null` when a number is missing,
 * the picture is unusable, or what is left is under `MIN_AREA_SIZE` on a side, so a tiny accidental
 * drag is never kept.
 */
export function fitArea(rect: AreaRect, image: Size): AreaRect | null {
  if (!hasSize(image) || !rect || ![rect.x, rect.y, rect.width, rect.height].every(isFiniteNumber)) return null;
  const maxX = Math.floor(image.width);
  const maxY = Math.floor(image.height);
  const left = clamp(Math.round(rect.x), 0, maxX);
  const top = clamp(Math.round(rect.y), 0, maxY);
  const right = clamp(Math.round(rect.x + rect.width), 0, maxX);
  const bottom = clamp(Math.round(rect.y + rect.height), 0, maxY);
  const width = right - left;
  const height = bottom - top;
  return width >= MIN_AREA_SIZE && height >= MIN_AREA_SIZE ? { x: left, y: top, width, height } : null;
}

/** The area two opposite corners of a drag make (in any direction), or `null` when it is under the minimum size. */
export function areaFromCorners(a: Point, b: Point, image: Size): AreaRect | null {
  if (!a || !b || ![a.x, a.y, b.x, b.y].every(isFiniteNumber)) return null;
  return fitArea({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }, image);
}

/** `area` moved by `dx`, `dy` image pixels, kept whole inside the picture. A step that is not a number moves nothing. */
export function moveArea<T extends AreaRect>(area: T, dx: number, dy: number, image: Size): T {
  if (!hasSize(image)) return area;
  const x = clamp(Math.round(area.x + (isFiniteNumber(dx) ? dx : 0)), 0, Math.max(0, Math.floor(image.width) - area.width));
  const y = clamp(Math.round(area.y + (isFiniteNumber(dy) ? dy : 0)), 0, Math.max(0, Math.floor(image.height) - area.height));
  return { ...area, x, y };
}

/**
 * `area` with the edges `handle` names dragged to `point` (image pixels). The other edges stay put, and
 * the area never gets under the minimum size or outside the picture. `n`, `e`, `s`, `w` move one edge,
 * the corners move two.
 */
export function resizeAreaTo<T extends AreaRect>(area: T, handle: AreaHandle, point: Point, image: Size): T {
  if (!hasSize(image) || !point || !isFiniteNumber(point.x) || !isFiniteNumber(point.y)) return area;
  const maxX = Math.floor(image.width);
  const maxY = Math.floor(image.height);
  let left = area.x;
  let top = area.y;
  let right = area.x + area.width;
  let bottom = area.y + area.height;
  if (handle.includes('w')) left = clamp(Math.round(point.x), 0, right - MIN_AREA_SIZE);
  if (handle.includes('e')) right = clamp(Math.round(point.x), left + MIN_AREA_SIZE, maxX);
  if (handle.includes('n')) top = clamp(Math.round(point.y), 0, bottom - MIN_AREA_SIZE);
  if (handle.includes('s')) bottom = clamp(Math.round(point.y), top + MIN_AREA_SIZE, maxY);
  return { ...area, x: left, y: top, width: right - left, height: bottom - top };
}

/** Whatever the size of a box on screen, its corner handles are at least this many screen pixels wide to press. */
export const MIN_HANDLE_HIT = 20;

/**
 * The widest and tallest a handle's pressable square may be, in screen pixels, on a box that shows as `box`
 * on screen. A handle is bigger on a touch screen (44 px) than the box itself can be (a line of text on a
 * phone is about 25 px tall), and where handle and box overlap the handle wins, so a small box could not
 * be moved by its body. Holding a handle to a third of the box (a third of twice its height, for a wide
 * and short one) leaves the middle of the box to move it; never under `MIN_HANDLE_HIT`.
 */
export function handleHitCap(box: Size): number {
  if (!box || !isFiniteNumber(box.width) || !isFiniteNumber(box.height)) return MIN_HANDLE_HIT;
  return Math.max(MIN_HANDLE_HIT, Math.floor(Math.min(box.width, box.height * 2) / 3));
}

/**
 * How far `point` (where a pointer pressed a handle) is from the edges that handle drags, in image
 * pixels; zero on an axis the handle does not move. Taking this off every later pointer position makes
 * the edge follow the pointer's own movement, so pressing a handle a little off its edge (a finger on a
 * big touch handle) does not make the edge jump to the pointer.
 */
export function grabOffset(area: AreaRect, handle: AreaHandle, point: Point): Point {
  if (!point || !isFiniteNumber(point.x) || !isFiniteNumber(point.y)) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  if (handle.includes('w')) x = point.x - area.x;
  if (handle.includes('e')) x = point.x - (area.x + area.width);
  if (handle.includes('n')) y = point.y - area.y;
  if (handle.includes('s')) y = point.y - (area.y + area.height);
  return { x, y };
}

/** The keyboard way to resize: the bottom-right corner moves by `dw`, `dh`, so a negative step shrinks the area. */
export function resizeAreaBy<T extends AreaRect>(area: T, dw: number, dh: number, image: Size): T {
  if (!hasSize(image)) return area;
  const right = clamp(Math.round(area.x + area.width + (isFiniteNumber(dw) ? dw : 0)), area.x + MIN_AREA_SIZE, Math.floor(image.width));
  const bottom = clamp(Math.round(area.y + area.height + (isFiniteNumber(dh) ? dh : 0)), area.y + MIN_AREA_SIZE, Math.floor(image.height));
  return { ...area, width: right - area.x, height: bottom - area.y };
}

/** One arrow-key step in image pixels: 1% of the longer side, so a press moves about the same on screen for a phone photo or a thumbnail. */
export function keyboardStep(image: Size): number {
  return hasSize(image) ? Math.max(1, Math.round(Math.max(image.width, image.height) / 100)) : 1;
}

/**
 * The box "Add area" puts on the picture, for the keyboard: half the picture's width and height, in the
 * middle, nudged for each area already there so a new one never sits exactly on an old one. `null` when
 * the picture cannot hold an area.
 */
export function defaultArea(existing: number, image: Size): AreaRect | null {
  if (!canHoldAreas(image)) return null;
  const width = Math.max(MIN_AREA_SIZE, Math.round(image.width / 2));
  const height = Math.max(MIN_AREA_SIZE, Math.round(image.height / 2));
  const step = Math.round(Math.min(image.width, image.height) * 0.05);
  const shift = (([0, 1, -1, 2, -2][Math.max(0, Math.floor(existing)) % 5] ?? 0) * step) || 0;
  return fitArea({ x: (image.width - width) / 2 + shift, y: (image.height - height) / 2 + shift, width, height }, image);
}

export interface AreaAdded {
  areas: OcrArea[];
  added: OcrArea | null;
  problem: AreaProblem | null;
}

/** The id a new area gets: above every id in use. */
function nextAreaId(areas: readonly OcrArea[]): number {
  return areas.reduce((highest, area) => Math.max(highest, area.id), 0) + 1;
}

/**
 * Adds a drawn (or default) rectangle as the last area, or says why it cannot be: the limit is reached,
 * the rectangle is under the minimum size, or the picture is too small for any area. The list is never changed
 * in that case.
 */
export function addArea(areas: readonly OcrArea[], rect: AreaRect | null, image: Size): AreaAdded {
  const current = [...areas];
  if (!canHoldAreas(image)) return { areas: current, added: null, problem: 'image-too-small' };
  if (current.length >= MAX_AREAS) return { areas: current, added: null, problem: 'limit' };
  const fitted = rect ? fitArea(rect, image) : null;
  if (!fitted) return { areas: current, added: null, problem: 'too-small' };
  const added: OcrArea = { ...fitted, id: nextAreaId(current) };
  return { areas: [...current, added], added, problem: null };
}

/** The areas without `id`. Numbers are places in the list, so the ones after it move up by one. */
export function removeArea(areas: readonly OcrArea[], id: number): OcrArea[] {
  return areas.filter((area) => area.id !== id);
}

/** The number the user sees for an area (its place in the list, from 1), or `null` when it is not in the list. */
export function areaNumber(areas: readonly OcrArea[], id: number): number | null {
  const index = areas.findIndex((area) => area.id === id);
  return index === -1 ? null : index + 1;
}

/** Plain words for why an area was not added, shown next to the picture. */
export function areaProblemMessage(problem: AreaProblem): string {
  switch (problem) {
    case 'limit':
      return `You can read up to ${MAX_AREAS} areas at a time. Delete one to draw another.`;
    case 'too-small':
      return `That area is smaller than ${MIN_AREA_SIZE} × ${MIN_AREA_SIZE} pixels in the image, so it was not kept. Drag a larger one.`;
    case 'image-too-small':
      return 'This image is too small to draw areas on. Read the whole image instead.';
  }
}

/** What a screen reader hears for an area: its number, size and place. */
export function describeArea(area: AreaRect, number: number): string {
  return `Area ${number}: ${area.width} by ${area.height} pixels, ${area.x} pixels from the left and ${area.y} from the top.`;
}

/** What an area read found, for the list under the text: how many words, how sure the engine was, or that it found none. */
export function describeAreaResult(page: Pick<PageResult, 'words' | 'confidence'>): string {
  if (!page || !isFiniteNumber(page.words) || page.words <= 0) return 'no text found';
  const words = `${page.words} ${page.words === 1 ? 'word' : 'words'}`;
  return isFiniteNumber(page.confidence) ? `${words}, ${Math.round(page.confidence)}% confidence` : words;
}

/**
 * The size an area has once it is cut from the full-size image, as the header the preparation step plans
 * its canvas from. The canvas limits and the upscale therefore apply to the area, not to the whole image.
 */
export function areaHeader(header: ImageHeader | null, area: AreaRect): ImageHeader {
  return { format: header?.format ?? 'png', width: area.width, height: area.height };
}

// ---------------------------------------------------------------------------------------------
// Pixel preprocessing
// ---------------------------------------------------------------------------------------------

export interface LuminanceSummary {
  samples: number;
  /** Mean luminance, 0–255. */
  mean: number;
  /** Share of sampled pixels darker than mid-grey (0–1). */
  darkFraction: number;
  /** 1st and 99th percentile of luminance. */
  low: number;
  high: number;
}

const EMPTY_SUMMARY: LuminanceSummary = { samples: 0, mean: 0, darkFraction: 0, low: 0, high: 255 };

function luminance(r: number, g: number, b: number): number {
  return Math.round(0.299 * r + 0.587 * g + 0.114 * b);
}

/** Summarises RGBA pixels (sampling at most `maxSamples` of them). Empty input gives `samples: 0`. */
export function summarizeLuminance(rgba: ArrayLike<number>, maxSamples = 250_000): LuminanceSummary {
  const pixels = Math.floor((rgba?.length ?? 0) / 4);
  if (pixels === 0) return { ...EMPTY_SUMMARY };
  const step = Math.max(1, Math.floor(pixels / Math.max(1, maxSamples)));
  const histogram = new Array<number>(256).fill(0);
  let samples = 0;
  let sum = 0;
  let dark = 0;
  for (let p = 0; p < pixels; p += step) {
    const i = p * 4;
    const value = Math.min(255, Math.max(0, luminance(Number(rgba[i]) || 0, Number(rgba[i + 1]) || 0, Number(rgba[i + 2]) || 0)));
    histogram[value] = (histogram[value] ?? 0) + 1;
    sum += value;
    if (value < 128) dark += 1;
    samples += 1;
  }
  const percentile = (fraction: number): number => {
    const target = fraction * samples;
    let seen = 0;
    for (let v = 0; v < 256; v += 1) {
      seen += histogram[v] ?? 0;
      if (seen >= target) return v;
    }
    return 255;
  };
  return { samples, mean: sum / samples, darkFraction: dark / samples, low: percentile(0.01), high: percentile(0.99) };
}

/** Light-on-dark detection. "Auto" inverts a clearly dark image so the text becomes dark on light. */
export function shouldInvert(summary: LuminanceSummary, setting: InvertSetting): boolean {
  if (setting === 'on') return true;
  if (setting === 'off') return false;
  return summary.samples > 0 && summary.mean < 115 && summary.darkFraction >= 0.6;
}

export interface ContrastRange {
  low: number;
  high: number;
}

/** Narrowest luminance span that is still stretched; anything flatter would only amplify noise. */
export const MIN_CONTRAST_SPAN = 24;

/**
 * The luminance range to stretch to 0–255, or `null` when the image has no usable range or already
 * spans it. `inverted` maps the measured range through the inversion that runs before the stretch.
 */
export function contrastRange(summary: LuminanceSummary, inverted: boolean): ContrastRange | null {
  if (summary.samples === 0) return null;
  const low = inverted ? 255 - summary.high : summary.low;
  const high = inverted ? 255 - summary.low : summary.high;
  if (high - low < MIN_CONTRAST_SPAN) return null;
  if (low <= 0 && high >= 255) return null;
  return { low, high };
}

export interface PixelOps {
  grayscale: boolean;
  invert: boolean;
  contrast: ContrastRange | null;
}

/** Applies grayscale, then inversion, then the contrast stretch to RGBA pixels, in place. Alpha is untouched. */
export function applyPreprocessing(rgba: Uint8ClampedArray | number[], ops: PixelOps): void {
  const range = ops.contrast;
  const span = range ? Math.max(1, range.high - range.low) : 1;
  const clamp = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));
  const adjust = (v: number): number => {
    let out = ops.invert ? 255 - v : v;
    if (range) out = clamp(((out - range.low) * 255) / span);
    return out;
  };
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    let r = Number(rgba[i]) || 0;
    let g = Number(rgba[i + 1]) || 0;
    let b = Number(rgba[i + 2]) || 0;
    if (ops.grayscale) {
      r = g = b = luminance(r, g, b);
    }
    rgba[i] = adjust(r);
    rgba[i + 1] = adjust(g);
    rgba[i + 2] = adjust(b);
  }
}

// ---------------------------------------------------------------------------------------------
// Engine profile
// ---------------------------------------------------------------------------------------------

export interface EngineProfile {
  /** Worker settings that can only change by creating a new worker. */
  languages: string;
  initConfig: Record<string, string>;
  /** Settings applied to a running worker. */
  parameters: Record<string, string>;
}

/** Tesseract page-segmentation modes used here: 3 = fully automatic, 6 = one uniform block of text. */
const PSM_AUTO = '3';
const PSM_SINGLE_BLOCK = '6';

/**
 * Text mode keeps Tesseract's defaults (dictionaries help prose). Code mode keeps spacing, treats the
 * page as one block, and turns every dictionary off at init so identifiers are never "corrected".
 */
export function engineProfile(language: OcrLanguage, mode: OcrMode): EngineProfile {
  const languages = languageCodes(language).join('+');
  if (mode === 'code') {
    return {
      languages,
      initConfig: {
        load_system_dawg: '0',
        load_freq_dawg: '0',
        load_punc_dawg: '0',
        load_number_dawg: '0',
        load_unambig_dawg: '0',
        load_bigram_dawg: '0',
      },
      parameters: { tessedit_pageseg_mode: PSM_SINGLE_BLOCK, preserve_interword_spaces: '1' },
    };
  }
  return {
    languages,
    initConfig: {},
    parameters: { tessedit_pageseg_mode: PSM_AUTO, preserve_interword_spaces: '0' },
  };
}

// ---------------------------------------------------------------------------------------------
// Recognised lines and indentation
// ---------------------------------------------------------------------------------------------

export interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  confidence: number;
  bbox: BBox;
}

export interface OcrLine {
  text: string;
  bbox: BBox;
  /** Baseline height in pixels, when Tesseract reported one. More stable than the box for line spacing. */
  baselineY?: number;
  words: OcrWord[];
}

function readBox(value: unknown): BBox | null {
  if (typeof value !== 'object' || value === null) return null;
  const box = value as Record<string, unknown>;
  const { x0, y0, x1, y1 } = box;
  if (![x0, y0, x1, y1].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  return { x0: x0 as number, y0: y0 as number, x1: x1 as number, y1: y1 as number };
}

/**
 * Flattens Tesseract's `blocks → paragraphs → lines → words` into lines, in reading order.
 * Anything that is not shaped like a result (null, missing arrays, bad boxes) is skipped.
 */
export function extractLines(blocks: unknown): OcrLine[] {
  const lines: OcrLine[] = [];
  if (!Array.isArray(blocks)) return lines;
  for (const block of blocks) {
    const paragraphs = (block as { paragraphs?: unknown } | null)?.paragraphs;
    if (!Array.isArray(paragraphs)) continue;
    for (const paragraph of paragraphs) {
      const rawLines = (paragraph as { lines?: unknown } | null)?.lines;
      if (!Array.isArray(rawLines)) continue;
      for (const raw of rawLines) {
        const line = raw as { text?: unknown; bbox?: unknown; baseline?: unknown; words?: unknown } | null;
        if (!line || typeof line.text !== 'string') continue;
        const bbox = readBox(line.bbox);
        if (!bbox) continue;
        const words: OcrWord[] = [];
        if (Array.isArray(line.words)) {
          for (const rawWord of line.words) {
            const word = rawWord as { text?: unknown; confidence?: unknown; bbox?: unknown } | null;
            const wordBox = readBox(word?.bbox);
            if (!word || typeof word.text !== 'string' || !wordBox) continue;
            const confidence = typeof word.confidence === 'number' && Number.isFinite(word.confidence) ? word.confidence : NaN;
            words.push({ text: word.text, confidence, bbox: wordBox });
          }
        }
        const baseline = readBox(line.baseline);
        lines.push({
          text: line.text,
          bbox,
          words,
          ...(baseline ? { baselineY: (baseline.y0 + baseline.y1) / 2 } : {}),
        });
      }
    }
  }
  return lines;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Median width of one character, from word boxes (words of 2+ characters when there are any). */
export function medianCharWidth(lines: readonly OcrLine[]): number {
  const perChar = (minLength: number): number[] => {
    const widths: number[] = [];
    for (const line of lines) {
      for (const word of line.words) {
        const text = word.text.trim();
        const width = word.bbox.x1 - word.bbox.x0;
        if (text.length >= minLength && width > 0) widths.push(width / text.length);
      }
    }
    return widths;
  };
  const longer = perChar(2);
  const widths = longer.length > 0 ? longer : perChar(1);
  if (widths.length > 0) return median(widths);
  // No word boxes: fall back to whole-line boxes.
  const fromLines = lines
    .map((line) => ({ text: line.text.trim(), width: line.bbox.x1 - line.bbox.x0 }))
    .filter((line) => line.text.length > 0 && line.width > 0)
    .map((line) => line.width / line.text.length);
  return median(fromLines);
}

export const MAX_INDENT_COLUMNS = 80;
const MAX_BLANK_LINES = 4;

export interface RebuildOptions {
  /** Re-insert blank lines where the vertical gap between lines is about a whole line or more. */
  blankLines?: boolean;
}

/**
 * Rebuilds each line's leading indentation from where it starts on the page.
 *
 * Tesseract drops leading spaces, so a screenshot of indented code comes back flat. The left edge
 * of each line is compared with the leftmost line, and the difference is converted into spaces
 * using the median character width (the code font is assumed to be monospaced). Lines are never
 * indented relative to anything but the leftmost line, so a snippet copied from deep inside a
 * function keeps its first line at column 0. Returns the text of each line, empty lines excluded
 * unless `blankLines` restores them.
 */
export function rebuildIndentation(lines: readonly OcrLine[], options: RebuildOptions = {}): string[] {
  const usable = lines
    .map((line) => ({ line, text: line.text.trim() }))
    .filter((entry) => entry.text !== '');
  if (usable.length === 0) return [];

  const charWidth = medianCharWidth(usable.map((entry) => entry.line));
  const leftOf = (line: OcrLine): number => line.words[0]?.bbox.x0 ?? line.bbox.x0;
  const lefts = usable.map((entry) => leftOf(entry.line)).filter((x) => Number.isFinite(x));
  const leftmost = lefts.length > 0 ? Math.min(...lefts) : 0;
  // Left edges wobble by a pixel or two. Measure from the average of the lines that start at the
  // left margin (within 3/4 of a character of the leftmost), not from the single leftmost pixel.
  const margin = lefts.filter((x) => x - leftmost <= 0.75 * charWidth);
  const reference = margin.length > 0 ? margin.reduce((sum, x) => sum + x, 0) / margin.length : leftmost;

  const yOf = (line: OcrLine): number => line.baselineY ?? line.bbox.y1;
  const gapBefore = (index: number): number => {
    const current = usable[index];
    const previous = usable[index - 1];
    return current && previous ? yOf(current.line) - yOf(previous.line) : 0;
  };
  const pitch = median(usable.map((_, index) => gapBefore(index)).filter((gap) => gap > 0));

  const output: string[] = [];
  usable.forEach((entry, index) => {
    if (options.blankLines && index > 0 && pitch > 0) {
      const blanks = Math.min(MAX_BLANK_LINES, Math.round(gapBefore(index) / pitch) - 1);
      for (let b = 0; b < blanks; b += 1) output.push('');
    }
    const columns =
      charWidth > 0 ? Math.min(MAX_INDENT_COLUMNS, Math.max(0, Math.round((leftOf(entry.line) - reference) / charWidth))) : 0;
    output.push(' '.repeat(columns) + entry.text);
  });
  return output;
}

// ---------------------------------------------------------------------------------------------
// Text normalisation
// ---------------------------------------------------------------------------------------------

const LIGATURES: Record<string, string> = {
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'st',
  '\uFB06': 'st',
};

/** Fixes what OCR commonly gets wrong about *characters* in code, without guessing letters (no O/0 or l/1). */
export function normalizeCode(text: string): string {
  if (typeof text !== 'string' || text === '') return '';
  return (
    text
      .replace(/\r\n?/g, '\n')
      .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
      .replace(/[\uFB00-\uFB06]/g, (ligature) => LIGATURES[ligature] ?? ligature)
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
      // Zero-width characters and soft hyphens are invisible but break compilers and diffs.
      .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/, ''))
      .join('\n')
      .replace(/\n+$/, '')
  );
}

/** Prose keeps its typography; only line endings and trailing blanks are tidied. */
export function normalizeText(text: string): string {
  if (typeof text !== 'string' || text === '') return '';
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n+$/, '');
}

// ---------------------------------------------------------------------------------------------
// Page range
// ---------------------------------------------------------------------------------------------

export interface PageRangeResult {
  pages: number[];
  error: string | null;
}

/**
 * Parses `1-3, 5` into ascending, de-duplicated page numbers. An empty expression means every
 * page, which is only accepted when the document has at most `maxPages` pages. Problems come back
 * as a message in `error`; nothing is thrown.
 */
export function parsePageRange(expression: string, totalPages: number, maxPages = MAX_PAGES_PER_RUN): PageRangeResult {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return { pages: [], error: 'Open a PDF with at least one page first.' };
  }
  const limit = Number.isInteger(maxPages) && maxPages >= 1 ? maxPages : MAX_PAGES_PER_RUN;
  const text = typeof expression === 'string' ? expression.trim() : '';

  if (text === '') {
    if (totalPages > limit) {
      return {
        pages: [],
        error: `This PDF has ${totalPages} pages, and one run reads at most ${limit}. Enter a range such as 1-${limit}.`,
      };
    }
    return { pages: Array.from({ length: totalPages }, (_, i) => i + 1), error: null };
  }

  const wanted = new Set<number>();
  for (const rawPart of text.split(',')) {
    const part = rawPart.trim();
    if (part === '') return { pages: [], error: 'There is an empty entry in the page range. Remove the extra comma.' };
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) return { pages: [], error: `"${part}" is not a page or a range. Use numbers like 1-3, 5.` };
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < 1) {
      return { pages: [], error: `Page numbers start at 1 ("${part}").` };
    }
    if (end < start) return { pages: [], error: `"${part}" runs backwards. Write it as ${end}-${start}.` };
    if (end > totalPages) {
      return { pages: [], error: `Page ${end} is past the end: this PDF has ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}.` };
    }
    for (let page = start; page <= end; page += 1) wanted.add(page);
  }

  if (wanted.size > limit) {
    return { pages: [], error: `That is ${wanted.size} pages, and one run reads at most ${limit}. Choose fewer.` };
  }
  return { pages: [...wanted].sort((a, b) => a - b), error: null };
}

// ---------------------------------------------------------------------------------------------
// Results, output and summary
// ---------------------------------------------------------------------------------------------

export type PageSource = 'ocr' | 'text-layer';

export interface PageResult {
  /** The PDF page, or the area's number (its place in the list, from 1) when an image was read by areas. */
  pageNumber: number;
  source: PageSource;
  text: string;
  words: number;
  lines: number;
  /** Mean word confidence, 0–100. `null` for text-layer pages and pages without readable words. */
  confidence: number | null;
}

/** Counts whitespace-separated words and non-empty lines. */
export function countWordsAndLines(text: string): { words: number; lines: number } {
  if (typeof text !== 'string' || text.trim() === '') return { words: 0, lines: 0 };
  const words = text.split(/\s+/).filter(Boolean).length;
  const lines = text.split('\n').filter((line) => line.trim() !== '').length;
  return { words, lines };
}

/** Mean of the finite word confidences, or `null` when there are none. */
export function meanConfidence(words: readonly { confidence: number }[]): number | null {
  const values = words.map((word) => word.confidence).filter((value) => Number.isFinite(value));
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function makeOcrPageResult(pageNumber: number, text: string, lines: readonly OcrLine[]): PageResult {
  const counts = countWordsAndLines(text);
  const confidence = counts.words === 0 ? null : meanConfidence(lines.flatMap((line) => line.words));
  return { pageNumber, source: 'ocr', text, ...counts, confidence };
}

export function makeTextLayerPageResult(pageNumber: number, text: string): PageResult {
  return { pageNumber, source: 'text-layer', text, ...countWordsAndLines(text), confidence: null };
}

/** True when the text layer of a PDF page holds enough characters to use instead of OCR. */
export function hasUsableTextLayer(text: string): boolean {
  if (typeof text !== 'string') return false;
  return text.replace(/\s+/g, '').length >= MIN_TEXT_LAYER_CHARS;
}

/**
 * The text shown in the output box. A single image is just its text. PDF pages are separated by
 * `--- Page 3 (OCR) ---` or `--- Page 3 (text layer) ---` lines, so it is clear where each came from.
 */
export function buildOutput(pages: readonly PageResult[], separators: boolean): string {
  if (!separators) return pages.map((page) => page.text).filter((text) => text !== '').join('\n\n');
  return pages
    .map((page) => {
      const origin = page.source === 'ocr' ? 'OCR' : 'text layer';
      const empty = page.text.trim() === '';
      const header = `--- Page ${page.pageNumber} (${origin}${empty ? ', no text found' : ''}) ---`;
      return empty ? header : `${header}\n${page.text}`;
    })
    .join('\n\n');
}

export interface OcrSummary {
  pages: number;
  ocrPages: number;
  textLayerPages: number;
  words: number;
  lines: number;
  /** Word-weighted mean confidence over the OCR'd pages, 0–100, or `null` when nothing was OCR'd. */
  confidence: number | null;
  /** OCR'd pages whose mean confidence is below `LOW_CONFIDENCE_THRESHOLD`. */
  lowConfidencePages: number[];
}

export function summarize(pages: readonly PageResult[]): OcrSummary {
  let words = 0;
  let lines = 0;
  let weighted = 0;
  let weight = 0;
  let ocrPages = 0;
  const lowConfidencePages: number[] = [];
  for (const page of pages) {
    words += page.words;
    lines += page.lines;
    if (page.source !== 'ocr') continue;
    ocrPages += 1;
    if (page.confidence !== null && Number.isFinite(page.confidence) && page.words > 0) {
      weighted += page.confidence * page.words;
      weight += page.words;
      if (page.confidence < LOW_CONFIDENCE_THRESHOLD) lowConfidencePages.push(page.pageNumber);
    }
  }
  return {
    pages: pages.length,
    ocrPages,
    textLayerPages: pages.length - ocrPages,
    words,
    lines,
    confidence: weight > 0 ? weighted / weight : null,
    lowConfidencePages,
  };
}

/** `report.png` → `report.txt`. Strips unsafe characters; falls back to `ocr-text.txt`. */
export function outputFileName(sourceName: string | null | undefined): string {
  const base = (sourceName ?? '')
    .replace(/\.[^./\\]+$/, '')
    // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80);
  return `${base === '' ? 'ocr-text' : base}.txt`;
}

// ---------------------------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------------------------

export type OcrStage = 'engine' | 'language' | 'text-layer' | 'rendering' | 'preparing' | 'recognizing';

export interface OcrProgress {
  stage: OcrStage;
  /** Progress within the stage, 0–1, or `null` when unknown. */
  fraction: number | null;
  /** 1-based position among the pages of this run (the areas, when an image is read by areas), and how many there are. */
  pageIndex: number;
  pageCount: number;
  /** The PDF page number being worked on, when the source is a PDF. */
  pageNumber: number | null;
  /** What `pageIndex` counts: pages (the default) or the areas of one image (D76). */
  unit?: 'page' | 'area';
}

/**
 * Maps a tesseract.js logger status ("loading tesseract core", "loading language traineddata",
 * "initializing api", "recognizing text", …) to a stage. Statuses that carry nothing to show give `null`.
 */
export function statusToStage(status: unknown): OcrStage | null {
  if (typeof status !== 'string') return null;
  const text = status.toLowerCase();
  if (text.includes('recogniz')) return 'recognizing';
  if (text.includes('core')) return 'engine';
  if (text.includes('language') || text.includes('initializ')) return 'language';
  return null;
}

/** Overall progress, 0–1: engine and language loading are the first tenth, then pages share the rest. */
export function overallProgress(progress: OcrProgress): number {
  const fraction = progress.fraction !== null && Number.isFinite(progress.fraction) ? Math.min(1, Math.max(0, progress.fraction)) : 0;
  if (progress.stage === 'engine') return 0.05 * fraction;
  if (progress.stage === 'language') return 0.05 + 0.05 * fraction;
  if (progress.stage === 'text-layer') return 0.1 * fraction;
  const count = Math.max(1, progress.pageCount);
  const done = Math.min(count, Math.max(0, progress.pageIndex - 1));
  const stageShare = progress.stage === 'recognizing' ? 0.7 + 0.3 * fraction : progress.stage === 'preparing' ? 0.3 + 0.4 * fraction : 0.3 * fraction;
  return Math.min(1, 0.1 + (0.9 * (done + stageShare)) / count);
}

export function describeProgress(progress: OcrProgress): string {
  const areas = progress.unit === 'area';
  const page =
    progress.pageCount > 1
      ? ` ${areas ? 'area' : 'page'} ${progress.pageIndex} of ${progress.pageCount}${progress.pageNumber !== null ? ` (PDF page ${progress.pageNumber})` : ''}`
      : '';
  const percent =
    progress.fraction !== null && Number.isFinite(progress.fraction) ? ` · ${Math.round(Math.min(1, Math.max(0, progress.fraction)) * 100)}%` : '';
  switch (progress.stage) {
    case 'engine':
      return `Loading the OCR engine${percent}`;
    case 'language':
      return `Loading language data${percent}`;
    case 'text-layer':
      return 'Checking which pages already have text';
    case 'rendering':
      return `Rendering${page || ' the image'}`;
    case 'preparing':
      return `Preparing${page || (areas ? ' the area' : ' the image')}`;
    case 'recognizing':
      return `Recognising${page || ' text'}${percent}`;
  }
}
