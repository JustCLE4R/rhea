import {
  cropBoxToPixels,
  getOrientedDimensions,
  type CropBoxPercent,
  type CropOutputMime,
  type RotationDegrees,
} from './logic';

export interface LoadedCropSource {
  image: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
}

export async function loadCropSource(file: File): Promise<LoadedCropSource> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error(`Could not decode "${file.name}". Choose a valid PNG, JPEG, or WebP image.`));
      element.src = url;
    });
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (naturalWidth <= 0 || naturalHeight <= 0) {
      throw new Error(`"${file.name}" reported invalid zero dimensions.`);
    }
    return { image: img, naturalWidth, naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function renderOrientedCanvas(
  image: HTMLImageElement,
  naturalWidth: number,
  naturalHeight: number,
  rotation: RotationDegrees,
  flipHorizontal: boolean,
  flipVertical: boolean,
): HTMLCanvasElement {
  const { width, height } = getOrientedDimensions(naturalWidth, naturalHeight, rotation);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable.');
  }

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.scale(flipHorizontal ? -1 : 1, flipVertical ? -1 : 1);
  ctx.drawImage(image, -naturalWidth / 2, -naturalHeight / 2, naturalWidth, naturalHeight);
  ctx.restore();

  return canvas;
}

export async function exportCroppedBlob(
  orientedCanvas: HTMLCanvasElement,
  cropBox: CropBoxPercent,
  format: CropOutputMime,
  qualityPercent: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const rect = cropBoxToPixels(cropBox, orientedCanvas.width, orientedCanvas.height);
  const outCanvas = document.createElement('canvas');
  outCanvas.width = rect.sw;
  outCanvas.height = rect.sh;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable.');
  }

  if (format === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, rect.sw, rect.sh);
  }

  ctx.drawImage(
    orientedCanvas,
    rect.sx,
    rect.sy,
    rect.sw,
    rect.sh,
    0,
    0,
    rect.sw,
    rect.sh,
  );

  const quality = Math.min(1, Math.max(0.01, qualityPercent / 100));
  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error('Browser failed to encode cropped image.'));
      },
      format,
      format === 'image/png' ? undefined : quality,
    );
  });

  return { blob, width: rect.sw, height: rect.sh };
}
