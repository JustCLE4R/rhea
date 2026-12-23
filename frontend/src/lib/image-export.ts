// Export formats, scales, size caps and file names for the canvas editors (Text to Image, Photo Collage;
// D51, D72). Pure: the canvas work itself is in image-canvas.ts.
import { clampNumber } from './editor-maths';

/** Export caps, in the style of D38: per side and in total pixels of the final picture. */
export const MAX_EXPORT_SIDE = 8192;
export const MAX_EXPORT_PIXELS = 32_000_000;

export type ExportFormat = 'png' | 'jpeg' | 'webp';
export type ExportScale = 1 | 2 | 3;

export const EXPORT_FORMATS: readonly { id: ExportFormat; label: string; mime: string; extension: string }[] = [
  { id: 'png', label: 'PNG', mime: 'image/png', extension: 'png' },
  { id: 'jpeg', label: 'JPEG', mime: 'image/jpeg', extension: 'jpg' },
  { id: 'webp', label: 'WebP', mime: 'image/webp', extension: 'webp' },
];

export const EXPORT_SCALES: readonly ExportScale[] = [1, 2, 3];

export function exportFormat(id: string): (typeof EXPORT_FORMATS)[number] {
  return EXPORT_FORMATS.find((format) => format.id === id) ?? (EXPORT_FORMATS[0] as (typeof EXPORT_FORMATS)[number]);
}

export interface ExportPlan {
  ok: boolean;
  width: number;
  height: number;
  /** Plain-language reason when `ok` is false. */
  message: string | null;
  /** The largest scale that fits the caps, or null when even 1× does not. */
  maxScale: ExportScale | null;
}

/** Checks the final pixel size against the per-side and total caps (D38 style). */
export function planExport(canvasWidth: number, canvasHeight: number, scale: number): ExportPlan {
  const factor = clampNumber(scale, 1, 3, 1);
  const w = Math.max(1, Math.round(clampNumber(canvasWidth, 1, 1_000_000, 1) * factor));
  const h = Math.max(1, Math.round(clampNumber(canvasHeight, 1, 1_000_000, 1) * factor));
  const fits = (scaleValue: number) => {
    const sw = Math.round(canvasWidth * scaleValue);
    const sh = Math.round(canvasHeight * scaleValue);
    return sw <= MAX_EXPORT_SIDE && sh <= MAX_EXPORT_SIDE && sw * sh <= MAX_EXPORT_PIXELS;
  };
  const maxScale = ([3, 2, 1] as const).find((candidate) => fits(candidate)) ?? null;
  if (w <= MAX_EXPORT_SIDE && h <= MAX_EXPORT_SIDE && w * h <= MAX_EXPORT_PIXELS) return { ok: true, width: w, height: h, message: null, maxScale };
  const size = `${w} × ${h} px (${(Math.round((w * h) / 100_000) / 10).toFixed(1)} MP)`;
  const limit = `The limit is ${MAX_EXPORT_SIDE} px per side and ${MAX_EXPORT_PIXELS / 1_000_000} MP.`;
  const advice = maxScale === null ? 'Make the canvas smaller first.' : `Try ${maxScale}× or lower.`;
  return { ok: false, width: w, height: h, message: `At ${factor}× the picture would be ${size}. ${limit} ${advice}`, maxScale };
}

/**
 * A safe file name from the first non-blank line of `text`: accents removed, lower case, letters and digits
 * joined by single hyphens, at most 40 characters. Emoji, symbols or nothing at all give `fallback`.
 * An extension that is not 2–5 lower-case letters or digits becomes `png`.
 */
export function safeFileName(text: string, fallback: string, extension: string): string {
  const safeExtension = /^[a-z0-9]{2,5}$/.test(extension) ? extension : 'png';
  const firstLine = text.split('\n').find((line) => line.trim() !== '') ?? '';
  const base = firstLine
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return `${base === '' ? fallback : base}.${safeExtension}`;
}
