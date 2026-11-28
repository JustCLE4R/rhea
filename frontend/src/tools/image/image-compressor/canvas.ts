import {
  computeCappedDimensions,
  resolveCompressionMime,
  type CompressMime,
  type CompressOptions,
} from './logic';

export interface CompressedFileOutput {
  blob: Blob;
  mime: CompressMime;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
}

export async function compressImageFile(
  file: File,
  options: CompressOptions,
): Promise<CompressedFileOutput> {
  const srcUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error(`Could not decode "${file.name}". Ensure it is a valid JPEG, PNG, or WebP.`));
      element.src = srcUrl;
    });

    const originalWidth = img.naturalWidth || img.width;
    const originalHeight = img.naturalHeight || img.height;
    if (originalWidth <= 0 || originalHeight <= 0) {
      throw new Error(`"${file.name}" reported zero dimensions.`);
    }

    const { width: outputWidth, height: outputHeight } = computeCappedDimensions(
      originalWidth,
      originalHeight,
      options.maxDimension,
    );

    const mime = resolveCompressionMime(file.type, options.outputFormat);
    const canvas = document.createElement('canvas');
    canvas.width = outputWidth;
    canvas.height = outputHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D Canvas context is unavailable.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outputWidth, outputHeight);
    }

    ctx.drawImage(img, 0, 0, outputWidth, outputHeight);

    const quality = Math.min(1, Math.max(0.01, options.quality / 100));
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error(`Failed to compress "${file.name}".`));
        },
        mime,
        mime === 'image/png' ? undefined : quality,
      );
    });

    return {
      blob,
      mime,
      originalWidth,
      originalHeight,
      outputWidth,
      outputHeight,
    };
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}
