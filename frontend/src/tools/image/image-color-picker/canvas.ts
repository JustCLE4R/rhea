import {
  extractDominantPalette,
  formatSampledPixel,
  type DominantColorSwatch,
  type SampledColor,
} from './logic';

export interface PixelSamplerBuffer {
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  rgba: Uint8Array;
  dominantPalette: DominantColorSwatch[];
}

export async function buildPixelSampler(file: File): Promise<PixelSamplerBuffer> {
  const isSvg = file.type.toLowerCase().includes('svg') || file.name.toLowerCase().endsWith('.svg');
  const blob = isSvg ? new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' }) : file;
  const objectUrl = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error(`Could not decode "${file.name}". Select a valid image file.`));
      element.src = objectUrl;
    });

    const naturalWidth = img.naturalWidth || img.width || 512;
    const naturalHeight = img.naturalHeight || img.height || 512;

    // Cap working sampling buffer at 1600px on longest side for fast, crisp sampling
    const maxSide = 1600;
    const scale =
      Math.max(naturalWidth, naturalHeight) > maxSide
        ? maxSide / Math.max(naturalWidth, naturalHeight)
        : 1;
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D Canvas context is unavailable.');
    }

    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const rgba = new Uint8Array(imageData.data.buffer);
    const dominantPalette = extractDominantPalette(rgba, 8);

    return {
      width,
      height,
      naturalWidth,
      naturalHeight,
      rgba,
      dominantPalette,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function samplePixelAt(
  buffer: PixelSamplerBuffer,
  x: number,
  y: number,
): SampledColor {
  const cx = Math.min(buffer.width - 1, Math.max(0, Math.floor(x)));
  const cy = Math.min(buffer.height - 1, Math.max(0, Math.floor(y)));
  const offset = (cy * buffer.width + cx) * 4;
  return formatSampledPixel(
    buffer.rgba[offset] ?? 0,
    buffer.rgba[offset + 1] ?? 0,
    buffer.rgba[offset + 2] ?? 0,
    buffer.rgba[offset + 3] ?? 255,
  );
}

/** Returns a `gridSize × gridSize` array of hex strings centered around `(x, y)` for the loupe. */
export function sampleLoupeGrid(
  buffer: PixelSamplerBuffer,
  x: number,
  y: number,
  radius = 3,
): string[] {
  const cx = Math.min(buffer.width - 1, Math.max(0, Math.floor(x)));
  const cy = Math.min(buffer.height - 1, Math.max(0, Math.floor(y)));
  const cells: string[] = [];

  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const sx = Math.min(buffer.width - 1, Math.max(0, cx + dx));
      const sy = Math.min(buffer.height - 1, Math.max(0, cy + dy));
      const idx = (sy * buffer.width + sx) * 4;
      cells.push(
        formatSampledPixel(
          buffer.rgba[idx] ?? 0,
          buffer.rgba[idx + 1] ?? 0,
          buffer.rgba[idx + 2] ?? 0,
        ).hex,
      );
    }
  }
  return cells;
}
