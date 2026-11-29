/**
 * Pure WinAnsi validation, color parsing, page-number formatting, and PDF stamping logic.
 * `pdf-lib` is dynamically imported inside async functions only.
 */

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;

export type WatermarkLayout = 'diagonal' | 'centered';
export type PageNumberPosition = 'bottom-center' | 'bottom-right' | 'top-right';
export type PageNumberFormat = 'page-of-total' | 'slash';

export interface WatermarkNumbersOptions {
  enableWatermark: boolean;
  watermarkText: string;
  watermarkLayout: WatermarkLayout;
  watermarkFontSize: number;
  watermarkOpacity: number;
  watermarkAngle: number;
  watermarkColorHex: string;
  enablePageNumbers: boolean;
  pageNumberPosition: PageNumberPosition;
  pageNumberFormat: PageNumberFormat;
  startAtNumber: number;
}

export const DEFAULT_WATERMARK_NUMBERS_OPTIONS: WatermarkNumbersOptions = {
  enableWatermark: true,
  watermarkText: 'CONFIDENTIAL',
  watermarkLayout: 'diagonal',
  watermarkFontSize: 48,
  watermarkOpacity: 0.22,
  watermarkAngle: 45,
  watermarkColorHex: '#dc2626',
  enablePageNumbers: true,
  pageNumberPosition: 'bottom-center',
  pageNumberFormat: 'page-of-total',
  startAtNumber: 1,
};

// Extra printable Unicode code points supported by PDF WinAnsiEncoding (Windows-1252 0x80–0x9F)
const WIN_ANSI_EXTRA_CODEPOINTS = new Set<number>([
  0x20ac, // €
  0x201a, // ‚
  0x0192, // ƒ
  0x201e, // „
  0x2026, // …
  0x2020, // †
  0x2021, // ‡
  0x02c6, // ˆ
  0x2030, // ‰
  0x0160, // Š
  0x2039, // ‹
  0x0152, // Œ
  0x017d, // Ž
  0x2018, // ‘
  0x2019, // ’
  0x201c, // “
  0x201d, // ”
  0x2022, // •
  0x2013, // –
  0x2014, // —
  0x02dc, // ˜
  0x2122, // ™
  0x0161, // š
  0x203a, // ›
  0x0153, // œ
  0x017e, // ž
  0x0178, // Ÿ
]);

export function isWinAnsiCodePoint(cp: number): boolean {
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0xa0 && cp <= 0xff) return true;
  return WIN_ANSI_EXTRA_CODEPOINTS.has(cp);
}

/**
 * Returns unique unsupported characters outside PDF StandardFonts WinAnsiEncoding.
 */
export function findUnsupportedWinAnsiChars(text: string): string[] {
  const unsupported = new Set<string>();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (!isWinAnsiCodePoint(cp)) {
      unsupported.add(ch);
    }
  }
  return [...unsupported];
}

export function validateWinAnsiText(text: string): string | null {
  const bad = findUnsupportedWinAnsiChars(text);
  if (bad.length === 0) return null;
  const shown = bad
    .slice(0, 5)
    .map((c) => `"${c}"`)
    .join(', ');
  return `Built-in PDF standard fonts support WinAnsi (Latin-1 / Western) characters only — unsupported ${bad.length === 1 ? 'character' : 'characters'}: ${shown}.`;
}

export function parseHexColorToRgb(
  hex: string,
): { r: number; g: number; b: number } | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = parseInt((cleaned[0] ?? '0') + (cleaned[0] ?? '0'), 16) / 255;
    const g = parseInt((cleaned[1] ?? '0') + (cleaned[1] ?? '0'), 16) / 255;
    const b = parseInt((cleaned[2] ?? '0') + (cleaned[2] ?? '0'), 16) / 255;
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16) / 255;
    const g = parseInt(cleaned.slice(2, 4), 16) / 255;
    const b = parseInt(cleaned.slice(4, 6), 16) / 255;
    return { r, g, b };
  }
  return null;
}

export function formatPageNumberLabel(
  pageIndexZeroBased: number,
  totalPages: number,
  format: PageNumberFormat,
  startAtNumber: number,
): string {
  const safeStart = Number.isInteger(startAtNumber) && startAtNumber >= 0 ? startAtNumber : 1;
  const current = safeStart + pageIndexZeroBased;
  const displayedTotal = safeStart + totalPages - 1;
  if (format === 'slash') {
    return `${current} / ${displayedTotal}`;
  }
  return `Page ${current} of ${displayedTotal}`;
}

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

function formatPdfError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/encrypt|password/i.test(raw)) {
    return 'This PDF is password-protected or encrypted. Decrypt it before stamping locally.';
  }
  if (/WinAnsi|encode/i.test(raw)) {
    return 'Watermark text contains characters not supported by PDF standard WinAnsi fonts.';
  }
  return 'Unable to parse PDF structure — the file appears corrupted or truncated.';
}

export async function inspectPdfPageCount(
  bytes: Uint8Array,
): Promise<{ pageCount: number; error: string | null }> {
  if (bytes.byteLength === 0) {
    return { pageCount: 0, error: 'File is empty (0 bytes).' };
  }
  if (!hasPdfMagicBytes(bytes)) {
    return { pageCount: 0, error: 'Missing "%PDF-" file header — not a valid PDF document.' };
  }
  try {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const count = doc.getPageCount();
    if (count < 1) {
      return { pageCount: 0, error: 'PDF contains 0 pages.' };
    }
    return { pageCount: count, error: null };
  } catch (err) {
    return { pageCount: 0, error: formatPdfError(err) };
  }
}

export async function applyWatermarkAndPageNumbers(
  sourceBytes: Uint8Array,
  options: WatermarkNumbersOptions,
): Promise<{ pdfBytes: Uint8Array<ArrayBuffer> | null; pageCount: number; error: string | null }> {
  if (!hasPdfMagicBytes(sourceBytes)) {
    return {
      pdfBytes: null,
      pageCount: 0,
      error: 'Missing "%PDF-" file header — not a valid PDF document.',
    };
  }

  const trimmedWatermark = options.watermarkText.trim();
  const hasActiveWatermark = options.enableWatermark && trimmedWatermark.length > 0;

  if (!hasActiveWatermark && !options.enablePageNumbers) {
    return {
      pdfBytes: null,
      pageCount: 0,
      error: 'Enable a non-empty watermark or page numbers before exporting.',
    };
  }

  if (options.enableWatermark && !trimmedWatermark) {
    return {
      pdfBytes: null,
      pageCount: 0,
      error: 'Enter watermark text or disable the watermark toggle.',
    };
  }

  if (hasActiveWatermark) {
    const winAnsiError = validateWinAnsiText(trimmedWatermark);
    if (winAnsiError) {
      return { pdfBytes: null, pageCount: 0, error: winAnsiError };
    }
  }

  const parsedColor = parseHexColorToRgb(options.watermarkColorHex);
  if (hasActiveWatermark && !parsedColor) {
    return {
      pdfBytes: null,
      pageCount: 0,
      error: 'Invalid watermark hex color — use a 6-digit hex code like "#dc2626".',
    };
  }

  if (!Number.isInteger(options.startAtNumber) || options.startAtNumber < 0) {
    return {
      pdfBytes: null,
      pageCount: 0,
      error: 'Start-at page number must be a non-negative integer (e.g. 1).',
    };
  }

  try {
    const { PDFDocument, StandardFonts, degrees, rgb } = await import('pdf-lib');
    const doc = await PDFDocument.load(sourceBytes, { updateMetadata: false });
    const pages = doc.getPages();
    const totalPages = pages.length;

    const boldFont = hasActiveWatermark
      ? await doc.embedFont(StandardFonts.HelveticaBold)
      : null;
    const regularFont = options.enablePageNumbers
      ? await doc.embedFont(StandardFonts.Helvetica)
      : null;

    const fontSize = Math.min(140, Math.max(12, options.watermarkFontSize));
    const opacity = Math.min(1, Math.max(0.05, options.watermarkOpacity));
    const angleDeg = options.watermarkLayout === 'centered' ? 0 : options.watermarkAngle;
    const angleRad = (angleDeg * Math.PI) / 180;

    for (let i = 0; i < totalPages; i++) {
      const page = pages[i];
      if (!page) continue;
      const { width, height } = page.getSize();

      if (hasActiveWatermark && boldFont && parsedColor) {
        const textWidth = boldFont.widthOfTextAtSize(trimmedWatermark, fontSize);
        const textHeight = boldFont.heightAtSize(fontSize, { descender: false });
        // Rotate text box around the geometric center of the page
        const cx = width / 2;
        const cy = height / 2;
        const x = cx - (textWidth / 2) * Math.cos(angleRad) + (textHeight / 2) * Math.sin(angleRad);
        const y = cy - (textWidth / 2) * Math.sin(angleRad) - (textHeight / 2) * Math.cos(angleRad);

        page.drawText(trimmedWatermark, {
          x,
          y,
          size: fontSize,
          font: boldFont,
          color: rgb(parsedColor.r, parsedColor.g, parsedColor.b),
          opacity,
          rotate: degrees(angleDeg),
        });
      }

      if (options.enablePageNumbers && regularFont) {
        const numFontSize = 10;
        const margin = 24;
        const label = formatPageNumberLabel(
          i,
          totalPages,
          options.pageNumberFormat,
          options.startAtNumber,
        );
        const labelW = regularFont.widthOfTextAtSize(label, numFontSize);

        let numX = (width - labelW) / 2;
        let numY = margin;

        if (options.pageNumberPosition === 'bottom-right') {
          numX = Math.max(margin, width - margin - labelW);
          numY = margin;
        } else if (options.pageNumberPosition === 'top-right') {
          numX = Math.max(margin, width - margin - labelW);
          numY = Math.max(margin, height - margin - numFontSize);
        }

        page.drawText(label, {
          x: numX,
          y: numY,
          size: numFontSize,
          font: regularFont,
          color: rgb(0.28, 0.32, 0.38),
          opacity: 0.9,
        });
      }
    }

    const saved = await doc.save();
    return {
      pdfBytes: new Uint8Array(saved),
      pageCount: totalPages,
      error: null,
    };
  } catch (err) {
    return {
      pdfBytes: null,
      pageCount: 0,
      error: formatPdfError(err),
    };
  }
}
