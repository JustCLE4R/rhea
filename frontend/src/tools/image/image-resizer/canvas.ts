import type { OutputImageMime, ResampleQuality } from './logic';

export interface LoadedImageSource {
  image: HTMLImageElement;
  width: number;
  height: number;
}

export async function loadImageFromFile(file: File): Promise<LoadedImageSource> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error(`Could not decode "${file.name}". Ensure it is a valid PNG, JPEG, or WebP file.`));
      element.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      throw new Error(`"${file.name}" reported invalid zero dimensions.`);
    }
    return { image: img, width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function renderResizedImageBlob(
  source: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  format: OutputImageMime,
  qualityPercent: number,
  smoothing: ResampleQuality,
  jpegBackground: string,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable in this browser.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = smoothing;

  if (format === 'image/jpeg') {
    ctx.fillStyle = jpegBackground || '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }

  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  const quality = Math.min(1, Math.max(0.01, qualityPercent / 100));
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Browser failed to encode the resized image.'));
      },
      format,
      format === 'image/png' ? undefined : quality,
    );
  });
}
