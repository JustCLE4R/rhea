/**
 * Pure color conversion (HEX, RGB, HSL, HSV, OKLCH), harmonious palette generation,
 * Tailwind-style 50–950 shade scale builder, and CSS custom-properties export.
 * No React, no DOM UI, never throws on user input.
 */

export type RandomSource = (bytes: Uint8Array<ArrayBuffer>) => void;

const cryptoRandomSource: RandomSource = (bytes) => {
  crypto.getRandomValues(bytes);
};

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface HslColor {
  h: number;
  s: number;
  l: number;
}

export interface HsvColor {
  h: number;
  s: number;
  v: number;
}

export interface OklchColor {
  l: number;
  c: number;
  h: number;
}

export type HarmonyType =
  | 'complementary'
  | 'analogous'
  | 'triadic'
  | 'split-complementary'
  | 'monochromatic';

export type CssExportFormat = 'hex' | 'oklch' | 'hsl';

export interface ColorConversion {
  hex: string;
  rgb: RgbColor;
  rgbCss: string;
  hsl: HslColor;
  hslCss: string;
  hsv: HsvColor;
  hsvCss: string;
  oklch: OklchColor;
  oklchCss: string;
  isLight: boolean;
}

export interface SwatchItem {
  label: string;
  hex: string;
  rgbCss: string;
  hslCss: string;
  oklchCss: string;
  isLight: boolean;
}

export interface ColorParseResult {
  rgb: RgbColor | null;
  error: string | null;
}

export const DEFAULT_BASE_HEX = '#6366f1';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function normalizeHue(hue: number): number {
  const mod = hue % 360;
  return mod < 0 ? mod + 360 : mod;
}

function srgbChannelToLinear(channel8Bit: number): number {
  const c = clamp(channel8Bit, 0, 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(linear: number): number {
  const clamped = clamp(linear, 0, 1);
  const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(clamp(s, 0, 1) * 255);
}

/** True when white text has worse contrast than dark text on this background. */
export function isLightColor(rgb: RgbColor): boolean {
  const lum =
    0.2126 * srgbChannelToLinear(rgb.r) +
    0.7152 * srgbChannelToLinear(rgb.g) +
    0.0722 * srgbChannelToLinear(rgb.b);
  return lum > 0.179;
}

export function rgbToHex(rgb: RgbColor): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

export function hexToRgb(raw: string): RgbColor | null {
  const trimmed = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = parseInt((trimmed[0] ?? '0') + (trimmed[0] ?? '0'), 16);
    const g = parseInt((trimmed[1] ?? '0') + (trimmed[1] ?? '0'), 16);
    const b = parseInt((trimmed[2] ?? '0') + (trimmed[2] ?? '0'), 16);
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    const r = parseInt(trimmed.slice(0, 2), 16);
    const g = parseInt(trimmed.slice(2, 4), 16);
    const b = parseInt(trimmed.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

export function rgbToHsl(rgb: RgbColor): HslColor {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }
    h = normalizeHue(h * 60);
  }

  return {
    h: roundTo(h, 1),
    s: roundTo(s * 100, 1),
    l: roundTo(l * 100, 1),
  };
}

export function hslToRgb(hsl: HslColor): RgbColor {
  const h = normalizeHue(hsl.h);
  const s = clamp(hsl.s, 0, 100) / 100;
  const l = clamp(hsl.l, 0, 100) / 100;

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (h < 60) {
    r1 = c;
    g1 = x;
  } else if (h < 120) {
    r1 = x;
    g1 = c;
  } else if (h < 180) {
    g1 = c;
    b1 = x;
  } else if (h < 240) {
    g1 = x;
    b1 = c;
  } else if (h < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function rgbToHsv(rgb: RgbColor): HsvColor {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = 0;
  if (delta !== 0) {
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }
    h = normalizeHue(h * 60);
  }

  const s = max === 0 ? 0 : delta / max;
  return {
    h: roundTo(h, 1),
    s: roundTo(s * 100, 1),
    v: roundTo(max * 100, 1),
  };
}

export function hsvToRgb(hsv: HsvColor): RgbColor {
  const h = normalizeHue(hsv.h);
  const s = clamp(hsv.s, 0, 100) / 100;
  const v = clamp(hsv.v, 0, 100) / 100;

  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (h < 60) {
    r1 = c;
    g1 = x;
  } else if (h < 120) {
    r1 = x;
    g1 = c;
  } else if (h < 180) {
    g1 = c;
    b1 = x;
  } else if (h < 240) {
    g1 = x;
    b1 = c;
  } else if (h < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function rgbToOklch(rgb: RgbColor): OklchColor {
  const lr = srgbChannelToLinear(rgb.r);
  const lg = srgbChannelToLinear(rgb.g);
  const lb = srgbChannelToLinear(rgb.b);

  const lLinear = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const mLinear = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const sLinear = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

  const lRoot = Math.cbrt(lLinear);
  const mRoot = Math.cbrt(mLinear);
  const sRoot = Math.cbrt(sLinear);

  const L = 0.2104542553 * lRoot + 0.793617785 * mRoot - 0.0040720468 * sRoot;
  const a = 1.9779984951 * lRoot - 2.428592205 * mRoot + 0.4505937099 * sRoot;
  const b = 0.0259040371 * lRoot + 0.7827717662 * mRoot - 0.808675766 * sRoot;

  const C = Math.hypot(a, b);
  const H = C < 1e-6 ? 0 : normalizeHue((Math.atan2(b, a) * 180) / Math.PI);

  return {
    l: roundTo(clamp(L, 0, 1), 4),
    c: roundTo(Math.max(0, C), 4),
    h: roundTo(H, 1),
  };
}

function oklchToLinearRgbRaw(l: number, c: number, h: number): { lr: number; lg: number; lb: number } {
  const rad = (normalizeHue(h) * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);

  const lRoot = l + 0.3963377774 * a + 0.2158037573 * b;
  const mRoot = l - 0.1055613458 * a - 0.0638541728 * b;
  const sRoot = l - 0.0894841775 * a - 1.291485548 * b;

  const lLinear = lRoot ** 3;
  const mLinear = mRoot ** 3;
  const sLinear = sRoot ** 3;

  return {
    lr: 4.0767416621 * lLinear - 3.3077115913 * mLinear + 0.2309699292 * sLinear,
    lg: -1.2684380046 * lLinear + 2.6097574011 * mLinear - 0.3413193965 * sLinear,
    lb: -0.0041960863 * lLinear - 0.7034186147 * mLinear + 1.707614701 * sLinear,
  };
}

function isInSrgbGamut(lr: number, lg: number, lb: number): boolean {
  const eps = 1e-4;
  return lr >= -eps && lr <= 1 + eps && lg >= -eps && lg <= 1 + eps && lb >= -eps && lb <= 1 + eps;
}

/** Converts OKLCH to sRGB, smoothly reducing chroma when outside the sRGB gamut to preserve hue. */
export function oklchToRgb(oklch: OklchColor): RgbColor {
  const l = clamp(oklch.l, 0, 1);
  const h = normalizeHue(oklch.h);
  const targetC = Math.max(0, oklch.c);

  if (l <= 0.0001) return { r: 0, g: 0, b: 0 };
  if (l >= 0.9999) return { r: 255, g: 255, b: 255 };

  let raw = oklchToLinearRgbRaw(l, targetC, h);
  if (!isInSrgbGamut(raw.lr, raw.lg, raw.lb)) {
    let low = 0;
    let high = targetC;
    for (let step = 0; step < 20; step += 1) {
      const mid = (low + high) / 2;
      const candidate = oklchToLinearRgbRaw(l, mid, h);
      if (isInSrgbGamut(candidate.lr, candidate.lg, candidate.lb)) {
        low = mid;
      } else {
        high = mid;
      }
    }
    raw = oklchToLinearRgbRaw(l, low, h);
  }

  return {
    r: linearChannelToSrgb(raw.lr),
    g: linearChannelToSrgb(raw.lg),
    b: linearChannelToSrgb(raw.lb),
  };
}

export function convertColor(rgb: RgbColor): ColorConversion {
  const safeRgb: RgbColor = {
    r: clamp(Math.round(rgb.r), 0, 255),
    g: clamp(Math.round(rgb.g), 0, 255),
    b: clamp(Math.round(rgb.b), 0, 255),
  };
  const hex = rgbToHex(safeRgb);
  const hsl = rgbToHsl(safeRgb);
  const hsv = rgbToHsv(safeRgb);
  const oklch = rgbToOklch(safeRgb);

  return {
    hex,
    rgb: safeRgb,
    rgbCss: `rgb(${safeRgb.r}, ${safeRgb.g}, ${safeRgb.b})`,
    hsl,
    hslCss: `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`,
    hsv,
    hsvCss: `hsv(${hsv.h}, ${hsv.s}%, ${hsv.v}%)`,
    oklch,
    oklchCss: `oklch(${oklch.l} ${oklch.c} ${oklch.h})`,
    isLight: isLightColor(safeRgb),
  };
}

/** Parses HEX, RGB, HSL, HSV, or OKLCH text into sRGB. Never throws. */
export function parseColorString(input: string): ColorParseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { rgb: null, error: 'Enter a color in HEX, RGB, HSL, HSV, or OKLCH format.' };
  }

  const hex = hexToRgb(trimmed);
  if (hex) return { rgb: hex, error: null };

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/i.exec(
    trimmed,
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      return { rgb: { r, g, b }, error: null };
    }
    return { rgb: null, error: 'RGB channel values must be between 0 and 255.' };
  }

  const hslMatch =
    /^hsla?\(\s*(-?\d+(?:\.\d+)?)(?:deg)?\s*[, ]\s*(\d+(?:\.\d+)?)%\s*[, ]\s*(\d+(?:\.\d+)?)%(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/i.exec(
      trimmed,
    );
  if (hslMatch) {
    const h = Number(hslMatch[1]);
    const s = Number(hslMatch[2]);
    const l = Number(hslMatch[3]);
    if (s <= 100 && l <= 100) {
      return { rgb: hslToRgb({ h, s, l }), error: null };
    }
    return { rgb: null, error: 'HSL saturation and lightness must be between 0% and 100%.' };
  }

  const hsvMatch =
    /^hsv\(\s*(-?\d+(?:\.\d+)?)(?:deg)?\s*[, ]\s*(\d+(?:\.\d+)?)%\s*[, ]\s*(\d+(?:\.\d+)?)%\s*\)$/i.exec(
      trimmed,
    );
  if (hsvMatch) {
    const h = Number(hsvMatch[1]);
    const s = Number(hsvMatch[2]);
    const v = Number(hsvMatch[3]);
    if (s <= 100 && v <= 100) {
      return { rgb: hsvToRgb({ h, s, v }), error: null };
    }
    return { rgb: null, error: 'HSV saturation and value must be between 0% and 100%.' };
  }

  const oklchMatch =
    /^oklch\(\s*(\d+(?:\.\d+)?)(%?)\s+[, ]?\s*(\d+(?:\.\d+)?)\s+[, ]?\s*(-?\d+(?:\.\d+)?)(?:deg)?(?:\s*\/\s*[\d.]+%?)?\s*\)$/i.exec(
      trimmed,
    );
  if (oklchMatch) {
    const rawL = Number(oklchMatch[1]);
    const isPercent = oklchMatch[2] === '%';
    const l = isPercent ? rawL / 100 : rawL;
    const c = Number(oklchMatch[3]);
    const h = Number(oklchMatch[4]);
    if (l >= 0 && l <= 1 && c >= 0 && c <= 0.5) {
      return { rgb: oklchToRgb({ l, c, h }), error: null };
    }
    return {
      rgb: null,
      error: 'OKLCH lightness must be 0–1 (or 0%–100%) and chroma between 0 and 0.5.',
    };
  }

  return {
    rgb: null,
    error:
      'Unrecognized color format. Try #6366f1, rgb(99, 102, 241), hsl(239, 84%, 67%), hsv(239, 59%, 95%), or oklch(0.585 0.204 277.1).',
  };
}

function toSwatch(label: string, rgb: RgbColor): SwatchItem {
  const conv = convertColor(rgb);
  return {
    label,
    hex: conv.hex,
    rgbCss: conv.rgbCss,
    hslCss: conv.hslCss,
    oklchCss: conv.oklchCss,
    isLight: conv.isLight,
  };
}

export function generateHarmonyPalette(rgb: RgbColor, harmony: HarmonyType): SwatchItem[] {
  const baseHsl = rgbToHsl(rgb);

  if (harmony === 'monochromatic') {
    const lightnesses = [20, 35, 50, 68, 84];
    return lightnesses.map((l, idx) =>
      toSwatch(`Mono ${idx + 1}`, hslToRgb({ h: baseHsl.h, s: baseHsl.s, l })),
    );
  }

  const shifts: Record<Exclude<HarmonyType, 'monochromatic'>, { label: string; offset: number }[]> = {
    complementary: [
      { label: 'Base', offset: 0 },
      { label: 'Complement', offset: 180 },
    ],
    analogous: [
      { label: '-30°', offset: -30 },
      { label: '-15°', offset: -15 },
      { label: 'Base', offset: 0 },
      { label: '+15°', offset: 15 },
      { label: '+30°', offset: 30 },
    ],
    triadic: [
      { label: 'Base', offset: 0 },
      { label: '+120°', offset: 120 },
      { label: '+240°', offset: 240 },
    ],
    'split-complementary': [
      { label: 'Base', offset: 0 },
      { label: '+150°', offset: 150 },
      { label: '+210°', offset: 210 },
    ],
  };

  return shifts[harmony].map(({ label, offset }) =>
    toSwatch(label, hslToRgb({ h: normalizeHue(baseHsl.h + offset), s: baseHsl.s, l: baseHsl.l })),
  );
}

const SHADE_TARGETS: { step: string; l: number; chromaFactor: number }[] = [
  { step: '50', l: 0.97, chromaFactor: 0.14 },
  { step: '100', l: 0.93, chromaFactor: 0.28 },
  { step: '200', l: 0.86, chromaFactor: 0.5 },
  { step: '300', l: 0.78, chromaFactor: 0.74 },
  { step: '400', l: 0.69, chromaFactor: 0.92 },
  { step: '500', l: 0.6, chromaFactor: 1.0 },
  { step: '600', l: 0.51, chromaFactor: 0.98 },
  { step: '700', l: 0.42, chromaFactor: 0.88 },
  { step: '800', l: 0.34, chromaFactor: 0.74 },
  { step: '900', l: 0.27, chromaFactor: 0.58 },
  { step: '950', l: 0.2, chromaFactor: 0.44 },
];

/** Generates an 11-step Tailwind-style 50–950 shade scale in OKLCH space. */
export function generateShadeScale(rgb: RgbColor): SwatchItem[] {
  const base = rgbToOklch(rgb);
  const peakChroma = base.c < 0.01 ? 0 : Math.max(base.c, 0.08);

  return SHADE_TARGETS.map(({ step, l, chromaFactor }) => {
    const shadeRgb = oklchToRgb({
      l,
      c: peakChroma * chromaFactor,
      h: base.h,
    });
    return toSwatch(step, shadeRgb);
  });
}

export function buildCssVariablesExport(
  rawPrefix: string,
  shades: SwatchItem[],
  harmony: SwatchItem[],
  format: CssExportFormat = 'hex',
): string {
  const sanitized = rawPrefix
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const prefix = sanitized || 'primary';

  const pickValue = (swatch: SwatchItem) => {
    if (format === 'oklch') return swatch.oklchCss;
    if (format === 'hsl') return swatch.hslCss;
    return swatch.hex;
  };

  const shadeLines = shades.map((s) => `  --color-${prefix}-${s.label}: ${pickValue(s)};`);
  const harmonyLines = harmony.map((s, idx) => {
    const slug =
      s.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || String(idx + 1);
    return `  --color-${prefix}-harmony-${idx + 1}-${slug}: ${pickValue(s)};`;
  });

  return [
    ':root {',
    `  /* ${prefix} shade scale (50–950) */`,
    ...shadeLines,
    '',
    '  /* Harmonious palette */',
    ...harmonyLines,
    '}',
  ].join('\n');
}

/** Generates a random vivid sRGB color using Web Crypto. */
export function generateRandomColorHex(source: RandomSource = cryptoRandomSource): string {
  const buf = new Uint8Array(3);
  source(buf);
  return rgbToHex({ r: buf[0] ?? 99, g: buf[1] ?? 102, b: buf[2] ?? 241 });
}
