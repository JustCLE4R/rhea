/**
 * Pure PNG/JPEG magic-byte detection, page layout math, and multi-image PDF builder.
 * `pdf-lib` is dynamically imported inside async functions only.
 */

export const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024;

export type PageSizePreset = 'a4' | 'letter' | 'fit';
export type PageOrientation = 'portrait' | 'landscape';
export type MarginPreset = 'none' | 'small' | 'medium' | 'large';

export interface ImageToPdfOptions {
  pageSize: PageSizePreset;
  orientation: PageOrientation;
  margin: MarginPreset;
}

export const DEFAULT_IMAGE_TO_PDF_OPTIONS: ImageToPdfOptions = {
  pageSize: 'a4',
  orientation: 'portrait',
  margin: 'small',
};

export interface ImageInputItem {
  name: string;
  bytes: Uint8Array;
}

export interface ImagePlacement {
  pageWidth: number;
  pageHeight: number;
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
}

const MARGIN_POINTS: Readonly<Record<MarginPreset, number>> = {
  none: 0,
  small: 18,
  medium: 36,
  large: 54,
};

const PAGE_DIMENSIONS_PT: Readonly<Record<Exclude<PageSizePreset, 'fit'>, readonly [number, number]>> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

export function detectImageFormat(bytes: Uint8Array): 'png' | 'jpeg' | null {
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'jpeg';
  }
  return null;
}

export function reorderImages<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

export function computeImagePlacement(
  imgWidth: number,
  imgHeight: number,
  options: ImageToPdfOptions,
): ImagePlacement {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const marginPt = MARGIN_POINTS[options.margin];

  if (options.pageSize === 'fit') {
    const pageWidth = safeW + marginPt * 2;
    const pageHeight = safeH + marginPt * 2;
    return {
      pageWidth,
      pageHeight,
      drawX: marginPt,
      drawY: marginPt,
      drawWidth: safeW,
      drawHeight: safeH,
    };
  }

  const [baseW, baseH] = PAGE_DIMENSIONS_PT[options.pageSize];
  const pageWidth = options.orientation === 'landscape' ? baseH : baseW;
  const pageHeight = options.orientation === 'landscape' ? baseW : baseH;

  const availW = Math.max(1, pageWidth - marginPt * 2);
  const availH = Math.max(1, pageHeight - marginPt * 2);
  const scale = Math.min(availW / safeW, availH / safeH);

  const drawWidth = safeW * scale;
  const drawHeight = safeH * scale;
  const drawX = (pageWidth - drawWidth) / 2;
  const drawY = (pageHeight - drawHeight) / 2;

  return {
    pageWidth,
    pageHeight,
    drawX,
    drawY,
    drawWidth,
    drawHeight,
  };
}

export async function buildPdfFromImages(
  images: readonly ImageInputItem[],
  options: ImageToPdfOptions = DEFAULT_IMAGE_TO_PDF_OPTIONS,
): Promise<{ pdfBytes: Uint8Array<ArrayBuffer> | null; pageCount: number; error: string | null }> {
  if (images.length === 0) {
    return { pdfBytes: null, pageCount: 0, error: null };
  }

  for (const img of images) {
    if (!detectImageFormat(img.bytes)) {
      return {
        pdfBytes: null,
        pageCount: 0,
        error: `${img.name}: Unsupported or invalid image header — upload PNG or JPEG files.`,
      };
    }
  }

  try {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();

    for (const img of images) {
      const format = detectImageFormat(img.bytes);
      let embedded;
      try {
        embedded =
          format === 'png' ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
      } catch {
        return {
          pdfBytes: null,
          pageCount: 0,
          error: `${img.name}: Failed to decode ${format?.toUpperCase() ?? 'image'} stream — the file may be corrupted.`,
        };
      }

      const layout = computeImagePlacement(embedded.width, embedded.height, options);
      const page = doc.addPage([layout.pageWidth, layout.pageHeight]);
      page.drawImage(embedded, {
        x: layout.drawX,
        y: layout.drawY,
        width: layout.drawWidth,
        height: layout.drawHeight,
      });
    }

    const saved = await doc.save();
    return {
      pdfBytes: new Uint8Array(saved),
      pageCount: images.length,
      error: null,
    };
  } catch {
    return {
      pdfBytes: null,
      pageCount: 0,
      error: 'Failed to generate PDF from images.',
    };
  }
}
