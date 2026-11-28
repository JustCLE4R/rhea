/**
 * Pure CSS + Tailwind arbitrary-class builders for Gradient, Box Shadow, and Border Radius.
 * No React, no DOM UI, never throws on user input.
 */

export type GradientType = 'linear' | 'radial';

export interface GradientStop {
  id: string;
  color: string;
  position: number;
}

export interface GradientOptions {
  type: GradientType;
  angle: number;
  stops: GradientStop[];
}

export interface ShadowLayer {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  opacity: number;
  inset: boolean;
}

export interface BoxShadowOptions {
  primary: ShadowLayer;
  includeAmbient: boolean;
  ambient: ShadowLayer;
}

export type BorderRadiusUnit = 'px' | '%';

export interface BorderRadiusOptions {
  linked: boolean;
  all: number;
  topLeft: number;
  topRight: number;
  bottomRight: number;
  bottomLeft: number;
  unit: BorderRadiusUnit;
}

export interface CssVisualOutput {
  cssValue: string;
  cssRule: string;
  tailwindClass: string;
}

export const DEFAULT_GRADIENT_OPTIONS: GradientOptions = {
  type: 'linear',
  angle: 135,
  stops: [
    { id: 'stop-1', color: '#6366f1', position: 0 },
    { id: 'stop-2', color: '#a855f7', position: 50 },
    { id: 'stop-3', color: '#ec4899', position: 100 },
  ],
};

export const DEFAULT_BOX_SHADOW_OPTIONS: BoxShadowOptions = {
  primary: {
    x: 0,
    y: 16,
    blur: 32,
    spread: -8,
    color: '#0f172a',
    opacity: 22,
    inset: false,
  },
  includeAmbient: true,
  ambient: {
    x: 0,
    y: 4,
    blur: 10,
    spread: -2,
    color: '#0f172a',
    opacity: 10,
    inset: false,
  },
};

export const DEFAULT_BORDER_RADIUS_OPTIONS: BorderRadiusOptions = {
  linked: true,
  all: 20,
  topLeft: 24,
  topRight: 8,
  bottomRight: 24,
  bottomLeft: 8,
  unit: 'px',
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function sanitizeHex(raw: string, fallback = '#6366f1'): string {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1] ?? '0';
    const g = trimmed[2] ?? '0';
    const b = trimmed[3] ?? '0';
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgbaString(hex: string, opacityPercent: number): string {
  const clean = sanitizeHex(hex, '#0f172a');
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const alpha = Math.round(clamp(opacityPercent, 0, 100)) / 100;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function toTailwindArbitraryToken(cssValue: string): string {
  return cssValue.replace(/\s*,\s*/g, ',').replace(/\s+/g, '_');
}

export function buildGradientCss(options: GradientOptions = DEFAULT_GRADIENT_OPTIONS): CssVisualOutput {
  const safeStops =
    options.stops.length >= 2
      ? options.stops
      : DEFAULT_GRADIENT_OPTIONS.stops;

  const sortedStops = [...safeStops]
    .map((stop) => ({
      color: sanitizeHex(stop.color),
      position: Math.round(clamp(stop.position, 0, 100)),
    }))
    .sort((a, b) => a.position - b.position);

  const stopsStr = sortedStops.map((s) => `${s.color} ${s.position}%`).join(', ');
  const angle = Math.round(clamp(options.angle, 0, 360));

  const cssValue =
    options.type === 'radial'
      ? `radial-gradient(circle at center, ${stopsStr})`
      : `linear-gradient(${angle}deg, ${stopsStr})`;

  return {
    cssValue,
    cssRule: `.gradient-surface {\n  background: ${cssValue};\n}`,
    tailwindClass: `bg-[${toTailwindArbitraryToken(cssValue)}]`,
  };
}

function formatShadowLayer(layer: ShadowLayer): string {
  const x = Math.round(clamp(layer.x, -100, 100));
  const y = Math.round(clamp(layer.y, -100, 100));
  const blur = Math.round(clamp(layer.blur, 0, 200));
  const spread = Math.round(clamp(layer.spread, -100, 100));
  const color = hexToRgbaString(layer.color, layer.opacity);
  const prefix = layer.inset ? 'inset ' : '';
  return `${prefix}${x}px ${y}px ${blur}px ${spread}px ${color}`;
}

export function buildBoxShadowCss(
  options: BoxShadowOptions = DEFAULT_BOX_SHADOW_OPTIONS,
): CssVisualOutput {
  const layers = [formatShadowLayer(options.primary)];
  if (options.includeAmbient) {
    layers.push(formatShadowLayer(options.ambient));
  }
  const cssValue = layers.join(', ');
  const cssFormatted = layers.length > 1 ? `\n    ${layers.join(',\n    ')}` : ` ${cssValue}`;

  return {
    cssValue,
    cssRule: `.elevated-card {\n  box-shadow:${cssFormatted};\n}`,
    tailwindClass: `shadow-[${toTailwindArbitraryToken(cssValue)}]`,
  };
}

export function buildBorderRadiusCss(
  options: BorderRadiusOptions = DEFAULT_BORDER_RADIUS_OPTIONS,
): CssVisualOutput {
  const maxVal = options.unit === '%' ? 50 : 200;
  const u = options.unit;

  if (options.linked) {
    const val = Math.round(clamp(options.all, 0, maxVal));
    const cssValue = `${val}${u}`;
    return {
      cssValue,
      cssRule: `.rounded-box {\n  border-radius: ${cssValue};\n}`,
      tailwindClass: `rounded-[${cssValue}]`,
    };
  }

  const tl = Math.round(clamp(options.topLeft, 0, maxVal));
  const tr = Math.round(clamp(options.topRight, 0, maxVal));
  const br = Math.round(clamp(options.bottomRight, 0, maxVal));
  const bl = Math.round(clamp(options.bottomLeft, 0, maxVal));

  const allEqual = tl === tr && tr === br && br === bl;
  const cssValue = allEqual ? `${tl}${u}` : `${tl}${u} ${tr}${u} ${br}${u} ${bl}${u}`;

  return {
    cssValue,
    cssRule: `.rounded-box {\n  border-radius: ${cssValue};\n}`,
    tailwindClass: `rounded-[${toTailwindArbitraryToken(cssValue)}]`,
  };
}
