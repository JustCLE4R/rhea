/** Pure helpers for raster → SVG tracing (the tracer itself runs in a Web Worker). */

export type Detail = 'low' | 'medium' | 'high';

export interface TraceSettings {
  colors: number;
  detail: Detail;
  /** Pre-blur to reduce noise in photos (0 = off). */
  smoothing: 0 | 2 | 5;
  /** Draw thin outlines around shapes (helps close tiny gaps between shapes). */
  outlines: boolean;
  /** Longest side of the image fed to the tracer; larger images are downscaled first. */
  maxDimension: number;
}

export const DEFAULT_SETTINGS: TraceSettings = { colors: 16, detail: 'medium', smoothing: 0, outlines: false, maxDimension: 800 };

export const COLOR_OPTIONS = [2, 4, 8, 16, 32, 64] as const;
export const MAX_DIMENSION_OPTIONS = [400, 800, 1200, 1600] as const;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

const DETAIL: Readonly<Record<Detail, { ltres: number; qtres: number; pathomit: number }>> = {
  low: { ltres: 2, qtres: 2, pathomit: 24 },
  medium: { ltres: 1, qtres: 1, pathomit: 8 },
  high: { ltres: 0.5, qtres: 0.5, pathomit: 2 },
};

/** imagetracerjs option object for the given settings (deterministic palette sampling). */
export function buildTracerOptions(settings: TraceSettings): Record<string, number | boolean> {
  const colors = Math.min(64, Math.max(2, Math.round(settings.colors)));
  return {
    ...DETAIL[settings.detail],
    numberofcolors: colors,
    colorsampling: 2, // deterministic palette (no randomness)
    colorquantcycles: 3,
    mincolorratio: 0,
    blurradius: settings.smoothing,
    blurdelta: 20,
    rightangleenhance: true,
    strokewidth: settings.outlines ? 1 : 0,
    linefilter: settings.detail === 'low',
    roundcoords: 1,
    scale: 1,
    viewbox: true,
    desc: false,
    layering: 0,
  };
}

/** Size to trace at: keeps aspect ratio, never upscales. */
export function targetSize(width: number, height: number, maxDimension: number): { width: number; height: number; scale: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0, scale: 0 };
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

export interface SvgStats {
  paths: number;
  bytes: number;
  colors: number;
}

export function svgStats(svg: string): SvgStats {
  const fills = new Set((svg.match(/fill="rgb\(\d+,\d+,\d+\)"/g) ?? []).map((m) => m));
  return { paths: (svg.match(/<path\b/g) ?? []).length, bytes: new TextEncoder().encode(svg).length, colors: fills.size };
}

/** Guarantees a viewBox (so the SVG scales) and removes fully transparent paths. */
export function finalizeSvg(svg: string): string {
  let out = svg.replace(/<path[^>]*opacity="0"[^>]*\/>/g, '');
  if (!/viewBox=/.test(out)) {
    const width = /width="([\d.]+)"/.exec(out)?.[1];
    const height = /height="([\d.]+)"/.exec(out)?.[1];
    if (width && height) out = out.replace('<svg ', `<svg viewBox="0 0 ${width} ${height}" `);
  }
  return out;
}

export function svgFileName(sourceName: string): string {
  return `${sourceName.replace(/\.[^.]+$/, '') || 'image'}.svg`;
}

export function percentChange(from: number, to: number): string {
  if (from <= 0) return '';
  const change = ((to - from) / from) * 100;
  return `${change > 0 ? '+' : ''}${change.toFixed(0)}%`;
}
