import {
  encodeRgbaToBmp,
  formatNeedsOpaqueBackground,
  getMimeAndExtension,
  parseHexColor,
  type FormatConvertOptions,
} from './logic';

export interface ConvertedImageOutput {
  blob: Blob;
  width: number;
  height: number;
  mime: string;
}

function isSvgFile(file: File): boolean {
  return (
    file.type.toLowerCase().includes('svg') || file.name.toLowerCase().endsWith('.svg')
  );
}

/**
 * Safely decodes raster or SVG files via an isolated `Image` element backed by a Blob URL
 * (never injecting untrusted SVG markup into the DOM) and encodes into PNG, JPEG, WebP, or BMP.
 */
export async function convertImageFile(
  file: File,
  options: FormatConvertOptions,
): Promise<ConvertedImageOutput> {
  const blobForImage = isSvgFile(file)
    ? new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' })
    : file;
  const objectUrl = URL.createObjectURL(blobForImage);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error(`Could not decode "${file.name}". Ensure it is a valid image or SVG.`));
      element.src = objectUrl;
    });

    const baseWidth = img.naturalWidth || img.width || 512;
    const baseHeight = img.naturalHeight || img.height || 512;
    const scale = isSvgFile(file) ? options.svgScale : 1;
    const width = Math.max(1, Math.round(baseWidth * scale));
    const height = Math.max(1, Math.round(baseHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D Canvas context is unavailable.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (options.targetFormat === 'jpeg') {
      ctx.fillStyle = options.backgroundColor || '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.drawImage(img, 0, 0, width, height);

    if (options.targetFormat === 'bmp24' || options.targetFormat === 'bmp32') {
      const imageData = ctx.getImageData(0, 0, width, height);
      const bitDepth = options.targetFormat === 'bmp32' ? 32 : 24;
      const bgRgb = parseHexColor(options.backgroundColor);
      const bmp = encodeRgbaToBmp(
        new Uint8Array(imageData.data.buffer),
        width,
        height,
        bitDepth,
        bgRgb,
      );
      if (bmp.error || !bmp.bytes) {
        throw new Error(bmp.error ?? 'Failed to encode BMP.');
      }
      return {
        blob: new Blob([bmp.bytes], { type: 'image/bmp' }),
        width,
        height,
        mime: 'image/bmp',
      };
    }

    const { mime } = getMimeAndExtension(options.targetFormat);
    const quality = Math.min(1, Math.max(0.01, options.quality / 100));
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (res) => {
          if (res) resolve(res);
          else reject(new Error(`Browser failed to encode "${file.name}" as ${mime}.`));
        },
        mime,
        options.targetFormat === 'png' ? undefined : quality,
      );
    });

    return { blob, width, height, mime };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export { formatNeedsOpaqueBackground };
