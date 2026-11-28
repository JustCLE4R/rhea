import { parse } from 'exifr';
import {
  normalizeExifMetadata,
  type CleanExportMime,
  type NormalizedExifReport,
} from './logic';

export interface LoadedExifImage {
  image: HTMLImageElement;
  width: number;
  height: number;
  report: NormalizedExifReport;
}

export async function inspectImageExif(file: File): Promise<LoadedExifImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error(`Could not decode "${file.name}" as a supported browser image.`));
      element.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    let rawTags: Record<string, unknown> | null = null;
    try {
      const parsed = (await parse(file, {
        tiff: true,
        exif: true,
        gps: true,
        xmp: true,
        iptc: true,
        icc: false,
      })) as Record<string, unknown> | undefined;
      rawTags = parsed ?? null;
    } catch {
      // Images without EXIF segments (e.g. clean PNGs/WebPs) return null cleanly
      rawTags = null;
    }

    return {
      image: img,
      width,
      height,
      report: normalizeExifMetadata(rawTags, width, height),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Re-encodes pixel data onto a fresh Canvas, stripping all EXIF, GPS, XMP, and IPTC metadata. */
export async function stripAllMetadataViaCanvas(
  image: HTMLImageElement,
  width: number,
  height: number,
  mime: CleanExportMime,
  qualityPercent = 92,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable.');
  }

  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }

  ctx.drawImage(image, 0, 0, width, height);

  const quality = Math.min(1, Math.max(0.1, qualityPercent / 100));
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Browser failed to export stripped image.'));
      },
      mime,
      mime === 'image/png' ? undefined : quality,
    );
  });
}
