/**
 * Visual PDF signature placement (pure helpers + pdf-lib stamping, loaded on demand).
 * This draws an IMAGE of a signature onto pages. It is not a cryptographic/PAdES signature and
 * does not prove identity or protect the document against changes.
 */

export const MAX_PDF_BYTES = 50 * 1024 * 1024;

export interface PageSelection {
  pages: number[];
  error: string | null;
}

/** Parses "all", "last", "1", "1,3-5" into sorted unique 1-based page numbers. */
export function parsePageSelection(input: string, pageCount: number): PageSelection {
  const text = input.trim().toLowerCase();
  if (pageCount < 1) return { pages: [], error: 'The document has no pages.' };
  if (text === '') return { pages: [], error: 'Enter page numbers, e.g. 1,3-5.' };
  if (text === 'all') return { pages: Array.from({ length: pageCount }, (_, i) => i + 1), error: null };
  const pages = new Set<number>();
  for (const part of text.split(',').map((p) => p.trim()).filter(Boolean)) {
    if (part === 'last') {
      pages.add(pageCount);
      continue;
    }
    const range = /^(\d+)\s*-\s*(\d+|last)$/.exec(part);
    if (range) {
      const start = Number(range[1]);
      const end = range[2] === 'last' ? pageCount : Number(range[2]);
      if (start < 1 || end > pageCount || start > end) return { pages: [], error: `Range "${part}" is outside pages 1–${pageCount}.` };
      for (let p = start; p <= end; p += 1) pages.add(p);
      continue;
    }
    if (!/^\d+$/.test(part)) return { pages: [], error: `"${part}" is not a page number or range.` };
    const page = Number(part);
    if (page < 1 || page > pageCount) return { pages: [], error: `Page ${page} does not exist (1–${pageCount}).` };
    pages.add(page);
  }
  return pages.size > 0 ? { pages: [...pages].sort((a, b) => a - b), error: null } : { pages: [], error: 'Enter page numbers, e.g. 1,3-5.' };
}

export interface PlacementInput {
  pageWidthPt: number;
  pageHeightPt: number;
  imageWidthPx: number;
  imageHeightPx: number;
  /** Left edge as a fraction of page width (0 = left). */
  xFraction: number;
  /** Top edge as a fraction of page height (0 = top), like on screen. */
  yFraction: number;
  /** Signature width as a fraction of page width. */
  widthFraction: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Converts screen-style fractions (top-left origin) to a PDF rectangle (bottom-left origin), kept on the page. */
export function computePlacement(input: PlacementInput): Rect {
  const aspect = input.imageWidthPx > 0 && input.imageHeightPx > 0 ? input.imageHeightPx / input.imageWidthPx : 0.4;
  let width = clamp(input.widthFraction, 0.02, 1) * input.pageWidthPt;
  let height = width * aspect;
  if (height > input.pageHeightPt) {
    height = input.pageHeightPt;
    width = height / aspect;
  }
  const left = clamp(input.xFraction * input.pageWidthPt, 0, input.pageWidthPt - width);
  const top = clamp(input.yFraction * input.pageHeightPt, 0, input.pageHeightPt - height);
  return { x: left, y: input.pageHeightPt - top - height, width, height };
}

/** Bounding box of pixels whose alpha exceeds `threshold`, or null if the image is empty. */
export function trimBounds(rgba: Uint8ClampedArray, width: number, height: number, threshold = 8): Rect | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((rgba[(y * width + x) * 4 + 3] ?? 0) > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Makes near-white pixels transparent (for photographed/scanned signatures). Returns a copy. */
export function removeLightBackground(rgba: Uint8ClampedArray, threshold = 225): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < out.length; i += 4) {
    const r = out[i] ?? 0;
    const g = out[i + 1] ?? 0;
    const b = out[i + 2] ?? 0;
    const lightness = (r + g + b) / 3;
    if (lightness >= threshold) out[i + 3] = 0;
    else if (lightness > threshold - 40) out[i + 3] = Math.round(((out[i + 3] ?? 255) * (threshold - lightness)) / 40); // soft edge
  }
  return out;
}

/** Standard PDF fonts only encode WinAnsi; replace other characters so the caption can be drawn. */
export function toWinAnsiSafe(text: string): string {
  return [...text].map((ch) => (ch.charCodeAt(0) <= 0xff && ch.charCodeAt(0) >= 0x20 ? ch : '?')).join('').slice(0, 120);
}

export interface ApplyOptions {
  pages: readonly number[];
  xFraction: number;
  yFraction: number;
  widthFraction: number;
  caption: string | null;
}

export interface ApplyResult {
  bytes: Uint8Array | null;
  error: string | null;
}

export async function applySignature(pdfBytes: Uint8Array, pngBytes: Uint8Array, options: ApplyOptions): Promise<ApplyResult> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  let doc: Awaited<ReturnType<typeof PDFDocument.load>>;
  try {
    doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    return { bytes: null, error: /encrypt/i.test(message) ? 'This PDF is encrypted or password-protected. Remove the protection first.' : 'This file could not be read as a PDF.' };
  }
  let image: Awaited<ReturnType<typeof doc.embedPng>>;
  try {
    image = await doc.embedPng(pngBytes);
  } catch {
    return { bytes: null, error: 'The signature image could not be embedded.' };
  }
  const font = options.caption ? await doc.embedFont(StandardFonts.Helvetica) : null;
  const pages = doc.getPages();
  for (const pageNumber of options.pages) {
    const page = pages[pageNumber - 1];
    if (!page) continue;
    const { width: pageWidthPt, height: pageHeightPt } = page.getSize();
    const rect = computePlacement({ pageWidthPt, pageHeightPt, imageWidthPx: image.width, imageHeightPx: image.height, xFraction: options.xFraction, yFraction: options.yFraction, widthFraction: options.widthFraction });
    page.drawImage(image, rect);
    if (font && options.caption) {
      const caption = toWinAnsiSafe(options.caption);
      const size = 8;
      page.drawText(caption, { x: rect.x, y: Math.max(2, rect.y - size - 2), size, font, color: rgb(0.25, 0.25, 0.3) });
    }
  }
  try {
    return { bytes: await doc.save(), error: null };
  } catch {
    return { bytes: null, error: 'The signed PDF could not be saved.' };
  }
}

export function signedFileName(name: string): string {
  return `${name.replace(/\.pdf$/i, '') || 'document'}-signed.pdf`;
}
