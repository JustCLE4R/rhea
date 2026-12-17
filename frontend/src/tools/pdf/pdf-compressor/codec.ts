/**
 * Browser image codec for "Keep text": decode with the browser, scale on a canvas, encode as JPEG.
 * Raw samples go straight to a canvas (no colour management), so a pixel keeps the value the PDF
 * stored for it.
 */
import type { ImageCodec, ImageSource } from './keep-text';

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return resolve(null);
        void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
      },
      'image/jpeg',
      quality,
    );
  });
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

async function drawSource(
  source: ImageSource,
  target: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): Promise<boolean> {
  if (source.kind === 'jpeg') {
    const bitmap = await createImageBitmap(
      new Blob([source.bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }),
      { colorSpaceConversion: 'none', imageOrientation: 'none' },
    );
    try {
      ctx.drawImage(bitmap, 0, 0, target.width, target.height);
    } finally {
      bitmap.close();
    }
    return true;
  }

  const { width, height, channels, data } = source;
  const full = document.createElement('canvas');
  full.width = width;
  full.height = height;
  const fullCtx = full.getContext('2d', { alpha: false });
  if (!fullCtx) return false;
  const rgba = fullCtx.createImageData(width, height);
  const out = rgba.data;
  const pixels = width * height;
  if (channels === 3) {
    for (let i = 0, s = 0, d = 0; i < pixels; i++, s += 3, d += 4) {
      out[d] = data[s] ?? 0;
      out[d + 1] = data[s + 1] ?? 0;
      out[d + 2] = data[s + 2] ?? 0;
      out[d + 3] = 255;
    }
  } else {
    for (let i = 0, d = 0; i < pixels; i++, d += 4) {
      const g = data[i] ?? 0;
      out[d] = g;
      out[d + 1] = g;
      out[d + 2] = g;
      out[d + 3] = 255;
    }
  }
  fullCtx.putImageData(rgba, 0, 0);
  ctx.drawImage(full, 0, 0, target.width, target.height);
  releaseCanvas(full);
  return true;
}

export const browserImageCodec: ImageCodec = {
  async reencode(source, target, quality) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, target.width);
    canvas.height = Math.max(1, target.height);
    try {
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (!(await drawSource(source, canvas, ctx))) return null;
      return await canvasToJpeg(canvas, quality);
    } catch {
      return null;
    } finally {
      releaseCanvas(canvas);
    }
  },
};
