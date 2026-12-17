/**
 * Pure rules for the PDF Compressor: presets, limits, which images may be redone,
 * the keep-only-if-smaller rule, size maths and file names. No React, no DOM, no pdf-lib
 * (the heavy work is in `keep-text.ts` and `pages-as-images.ts`).
 */

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;

/** "Pages as images" limits (D38 style: caps that keep one tab alive). */
export const MAX_PAGES_AS_IMAGES = 300;
export const MAX_PAGE_SIDE_PX = 4096;
export const MAX_PAGE_PIXELS = 16_000_000;
/** Largest single image "Keep text" will decode (width × height). */
export const MAX_IMAGE_PIXELS = 40_000_000;
/** Images whose stored data is smaller than this are not worth redoing. */
export const MIN_IMAGE_BYTES = 4096;

export type CompressMode = 'keep-text' | 'pages-as-images';
export type PresetId = 'small' | 'balanced' | 'high';

export interface QualitySettings {
  /** Target resolution in dots per inch. */
  dpi: number;
  /** JPEG quality, 20–95 (percent). */
  quality: number;
}

export const PRESETS: Readonly<Record<PresetId, QualitySettings>> = {
  small: { dpi: 100, quality: 55 },
  balanced: { dpi: 150, quality: 72 },
  high: { dpi: 220, quality: 85 },
};

export const PRESET_LABELS: Readonly<Record<PresetId, string>> = {
  small: 'Small',
  balanced: 'Balanced',
  high: 'High quality',
};

export const DEFAULT_PRESET: PresetId = 'balanced';

export const DPI_RANGE = { min: 50, max: 300 } as const;
export const QUALITY_RANGE = { min: 20, max: 95 } as const;

export function clampSettings(raw: { dpi: number; quality: number }): QualitySettings {
  const dpi = Number.isFinite(raw.dpi) ? raw.dpi : PRESETS[DEFAULT_PRESET].dpi;
  const quality = Number.isFinite(raw.quality) ? raw.quality : PRESETS[DEFAULT_PRESET].quality;
  return {
    dpi: Math.round(Math.min(DPI_RANGE.max, Math.max(DPI_RANGE.min, dpi))),
    quality: Math.round(Math.min(QUALITY_RANGE.max, Math.max(QUALITY_RANGE.min, quality))),
  };
}

/** The preset whose values equal these settings, or null when they were tuned by hand. */
export function matchingPreset(settings: QualitySettings): PresetId | null {
  for (const id of Object.keys(PRESETS) as PresetId[]) {
    const p = PRESETS[id];
    if (p.dpi === settings.dpi && p.quality === settings.quality) return id;
  }
  return null;
}

// ── Input checks ─────────────────────────────────────────────────────────────

/** `%PDF-` within the first 1,024 bytes (ISO 32000-1 §7.5.2). */
export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  const limit = Math.min(bytes.byteLength - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

/** Plain-language message for a file we cannot work with, or null when it may proceed. */
export function checkInputFile(name: string, bytes: Uint8Array): string | null {
  if (bytes.byteLength === 0) return `${name} is empty (0 bytes).`;
  if (bytes.byteLength > MAX_PDF_FILE_BYTES) {
    return `${name} is larger than 50 MiB, which is more than this tool can handle in the browser.`;
  }
  if (!hasPdfMagicBytes(bytes)) return `${name} is not a PDF file.`;
  return null;
}

/** Turns a pdf-lib / pdf.js load error into one plain sentence. */
export function describeLoadError(err: unknown, name: string): string {
  const raw = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  if (/encrypt|password/i.test(raw)) {
    return `${name} is password-protected. Remove the password first, then compress it.`;
  }
  return `${name} looks damaged or incomplete, so it can't be read.`;
}

export function checkPagesAsImagesLimit(pageCount: number): string | null {
  if (pageCount > MAX_PAGES_AS_IMAGES) {
    return `Pages as images handles up to ${MAX_PAGES_AS_IMAGES} pages and this PDF has ${pageCount}. Use Keep text instead.`;
  }
  return null;
}

export interface PagePlan {
  widthPx: number;
  heightPx: number;
  /** Render scale for pdf.js (pixels per PDF point). */
  scale: number;
  /** The dpi actually used when the page is too big for the caps, otherwise null. */
  reducedToDpi: number | null;
}

/** Size to render one page at: the wanted dpi, lowered when a cap would be exceeded. */
export function planPageRender(widthPt: number, heightPt: number, dpi: number): PagePlan {
  const w = Math.max(1, Number.isFinite(widthPt) ? widthPt : 1);
  const h = Math.max(1, Number.isFinite(heightPt) ? heightPt : 1);
  const wanted = dpi / 72;
  const sideCap = MAX_PAGE_SIDE_PX / Math.max(w, h);
  const areaCap = Math.sqrt(MAX_PAGE_PIXELS / (w * h));
  const scale = Math.min(wanted, sideCap, areaCap);
  const reduced = scale < wanted - 1e-9;
  return {
    widthPx: Math.max(1, Math.round(w * scale)),
    heightPx: Math.max(1, Math.round(h * scale)),
    scale,
    reducedToDpi: reduced ? Math.max(1, Math.floor(scale * 72)) : null,
  };
}

// ── Images (Keep text) ───────────────────────────────────────────────────────

export type SkipReason =
  | 'image-mask'
  | 'decode-array'
  | 'bit-depth'
  | 'colour-space'
  | 'filter'
  | 'mask'
  | 'too-small'
  | 'too-large'
  | 'unreadable';

export const SKIP_LABELS: Readonly<Record<SkipReason, string>> = {
  'image-mask': 'stencil masks',
  'decode-array': 'custom colour mapping (Decode)',
  'bit-depth': 'not 8 bits per colour',
  'colour-space': 'CMYK, indexed or special colours',
  filter: 'formats other than JPEG and Flate',
  mask: 'masks and transparency channels',
  'too-small': 'already tiny',
  'too-large': 'too many pixels for the browser',
  unreadable: "couldn't be decoded",
};

export type ImageColour = 'rgb' | 'gray' | 'cmyk' | 'indexed' | 'other';
export type ImageFilter = 'none' | 'flate' | 'dct' | 'other';

export interface ImageInfo {
  width: number;
  height: number;
  /** null when the entry is absent. */
  bitsPerComponent: number | null;
  colour: ImageColour;
  filter: ImageFilter;
  isImageMask: boolean;
  hasDecode: boolean;
  /** The image has a /Mask (stencil or colour key) or /Matte. */
  hasHardMask: boolean;
  /** Another image uses this one as its soft mask. */
  isMaskOfOther: boolean;
  /** Stored (still encoded) size. */
  byteLength: number;
  /** Colour components in a JPEG's own header, when known. */
  jpegComponents?: number | null;
}

export type Eligibility = { eligible: true } | { eligible: false; reason: SkipReason };

/**
 * Whether an image may be re-encoded without changing how the page looks.
 * Anything doubtful is skipped: a page that looks wrong is worse than a few spare kilobytes.
 */
export function classifyImage(info: ImageInfo): Eligibility {
  const no = (reason: SkipReason): Eligibility => ({ eligible: false, reason });
  if (info.isImageMask) return no('image-mask');
  if (info.isMaskOfOther || info.hasHardMask) return no('mask');
  if (info.hasDecode) return no('decode-array');
  if (info.filter === 'other') return no('filter');
  if (info.filter !== 'dct' && info.bitsPerComponent !== 8) return no('bit-depth');
  if (info.filter === 'dct' && info.bitsPerComponent !== null && info.bitsPerComponent !== 8) {
    return no('bit-depth');
  }
  if (info.colour !== 'rgb' && info.colour !== 'gray') return no('colour-space');
  if (info.filter === 'dct' && info.jpegComponents != null) {
    const expected = info.colour === 'rgb' ? 3 : 1;
    if (info.jpegComponents !== expected) return no('colour-space');
  }
  if (!(info.width > 0 && info.height > 0)) return no('unreadable');
  if (info.width * info.height > MAX_IMAGE_PIXELS) return no('too-large');
  if (info.byteLength < MIN_IMAGE_BYTES) return no('too-small');
  return { eligible: true };
}

/** Reads the colour component count and size from a JPEG's SOF marker. */
export function readJpegInfo(
  bytes: Uint8Array,
): { width: number; height: number; components: number } | null {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.byteLength) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === undefined) return null;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      return {
        height: ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0),
        width: ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0),
        components: bytes[i + 9] ?? 0,
      };
    }
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}

export interface TargetSize {
  width: number;
  height: number;
  /** False when the image is already at or under the target. */
  resized: boolean;
}

/**
 * The size to re-encode an image at: its long side limited to `maxLongSidePx`
 * (never enlarged, aspect ratio kept).
 */
export function targetImageSize(
  width: number,
  height: number,
  maxLongSidePx: number,
): TargetSize {
  const long = Math.max(width, height);
  if (!(long > 0) || !(maxLongSidePx > 0) || long <= maxLongSidePx) {
    return { width, height, resized: false };
  }
  const f = maxLongSidePx / long;
  return {
    width: Math.max(1, Math.round(width * f)),
    height: Math.max(1, Math.round(height * f)),
    resized: true,
  };
}

/**
 * An image can never be shown larger than the biggest page, so its long side needs no more than
 * `dpi` × that page's long side in inches. (Where it sits on the page is not parsed: D62.)
 */
export function maxLongSidePx(dpi: number, longestPageSidePt: number): number {
  return Math.max(1, Math.round((dpi * longestPageSidePt) / 72));
}

/** A re-encoded image replaces the original only when it is strictly smaller. */
export function keepIfSmaller(originalBytes: number, newBytes: number): boolean {
  return newBytes > 0 && newBytes < originalBytes;
}

// ── Results ──────────────────────────────────────────────────────────────────

export interface Savings {
  savedBytes: number;
  /** 0–100, one decimal; negative when the result grew. */
  percent: number;
  smaller: boolean;
}

export function computeSavings(originalSize: number, newSize: number): Savings {
  if (!(originalSize > 0)) return { savedBytes: 0, percent: 0, smaller: false };
  const savedBytes = originalSize - newSize;
  const percent = Math.round((savedBytes / originalSize) * 1000) / 10;
  return { savedBytes, percent, smaller: newSize > 0 && newSize < originalSize };
}

export function formatPercent(percent: number): string {
  const p = Math.abs(percent) < 0.05 ? 0 : percent;
  return `${p.toFixed(1)}%`;
}

export type SkipCounts = Partial<Record<SkipReason, number>>;

export function totalSkipped(counts: SkipCounts): number {
  let n = 0;
  for (const v of Object.values(counts)) n += v ?? 0;
  return n;
}

/** "3 stencil masks, 2 already tiny" in a stable order, or an empty string. */
export function describeSkips(counts: SkipCounts): string {
  const order = Object.keys(SKIP_LABELS) as SkipReason[];
  return order
    .filter((r) => (counts[r] ?? 0) > 0)
    .map((r) => `${counts[r]} ${SKIP_LABELS[r]}`)
    .join(', ');
}

/** `<name>-compressed.pdf`, safe for every file system. */
export function compressedFileName(original: string): string {
  const base = original
    .replace(/\.pdf$/i, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 120);
  return `${base || 'document'}-compressed.pdf`;
}

/**
 * Undoes the PNG row predictors (/Predictor 10–15) that Flate image streams often use.
 * pdf-lib's Flate decoder does not do this, so the raw samples come out filtered.
 * Returns null when the data does not fit the stated geometry.
 */
export function undoPngPredictor(
  data: Uint8Array,
  columns: number,
  bytesPerPixel: number,
): Uint8Array<ArrayBuffer> | null {
  if (!(columns > 0) || !(bytesPerPixel > 0)) return null;
  const rowBytes = columns * bytesPerPixel;
  const stride = rowBytes + 1;
  if (data.byteLength === 0 || data.byteLength % stride !== 0) return null;
  const rows = data.byteLength / stride;
  const out = new Uint8Array(rows * rowBytes);
  for (let r = 0; r < rows; r++) {
    const filter = data[r * stride] ?? 0;
    const src = r * stride + 1;
    const dst = r * rowBytes;
    const prev = dst - rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const x = data[src + i] ?? 0;
      const a = i >= bytesPerPixel ? (out[dst + i - bytesPerPixel] ?? 0) : 0;
      const b = r > 0 ? (out[prev + i] ?? 0) : 0;
      const c = r > 0 && i >= bytesPerPixel ? (out[prev + i - bytesPerPixel] ?? 0) : 0;
      let v: number;
      switch (filter) {
        case 0:
          v = x;
          break;
        case 1:
          v = x + a;
          break;
        case 2:
          v = x + b;
          break;
        case 3:
          v = x + ((a + b) >> 1);
          break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default:
          return null;
      }
      out[dst + i] = v & 0xff;
    }
  }
  return out;
}
