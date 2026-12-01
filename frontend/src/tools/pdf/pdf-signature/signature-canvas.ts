import { removeLightBackground, trimBounds } from './logic';

/** Browser-only canvas helpers for producing a trimmed, transparent PNG signature. */

export interface SignatureImage {
  bytes: Uint8Array;
  url: string;
  width: number;
  height: number;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
  });
}

/** Crops transparent margins (with a small padding) and exports PNG bytes + an object URL (caller revokes). */
export async function exportTrimmed(canvas: HTMLCanvasElement, options: { removeBackground?: boolean } = {}): Promise<SignatureImage | null> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = options.removeBackground ? removeLightBackground(image.data) : image.data;
  const bounds = trimBounds(data, canvas.width, canvas.height);
  if (!bounds) return null;
  const pad = 6;
  const x = Math.max(0, bounds.x - pad);
  const y = Math.max(0, bounds.y - pad);
  const width = Math.min(canvas.width - x, bounds.width + pad * 2);
  const height = Math.min(canvas.height - y, bounds.height + pad * 2);
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  const full = new ImageData(new Uint8ClampedArray(data), canvas.width, canvas.height);
  outCtx.putImageData(full, -x, -y);
  const blob = await canvasToBlob(out);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), url: URL.createObjectURL(blob), width, height };
}

export const SIGNATURE_FONTS = [
  { value: 'script', label: 'Script', css: '"Segoe Script", "Brush Script MT", "Snell Roundhand", "URW Chancery L", cursive' },
  { value: 'handwriting', label: 'Handwriting', css: '"Lucida Handwriting", "Bradley Hand", "Comic Sans MS", cursive' },
  { value: 'serif', label: 'Formal serif', css: 'Georgia, "Times New Roman", serif' },
] as const;

/** Renders typed text as a signature onto a fresh canvas. */
export function renderTypedSignature(text: string, fontCss: string, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const fontSize = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.font = `italic ${fontSize}px ${fontCss}`;
  const width = Math.ceil(ctx.measureText(text).width) + fontSize;
  canvas.width = Math.max(1, Math.min(4000, width));
  canvas.height = Math.round(fontSize * 1.8);
  ctx.font = `italic ${fontSize}px ${fontCss}`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, fontSize / 2, canvas.height / 2);
  return canvas;
}

/** Draws an uploaded image onto a canvas, downscaled to at most `maxSide` pixels. */
export async function imageFileToCanvas(file: File, maxSide = 1600): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}
