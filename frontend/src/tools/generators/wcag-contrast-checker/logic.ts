/**
 * Pure WCAG 2.1 contrast calculation, AA/AAA criterion checks, and nearest-passing
 * shade suggestion. No React, no DOM UI, never throws on user input.
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface WcagSuggestion {
  hex: string;
  ratio: number;
  formattedRatio: string;
}

export interface WcagEvaluation {
  foregroundHex: string;
  backgroundHex: string;
  foregroundError: string | null;
  backgroundError: string | null;
  ratio: number | null;
  formattedRatio: string;
  aaNormal: boolean;
  aaaNormal: boolean;
  aaLarge: boolean;
  aaaLarge: boolean;
  aaUiComponents: boolean;
  overallGrade: 'AAA' | 'AA' | 'AA Large' | 'Fail';
  aaSuggestion: WcagSuggestion | null;
  aaaSuggestion: WcagSuggestion | null;
}

export const DEFAULT_FOREGROUND = '#1e293b';
export const DEFAULT_BACKGROUND = '#ffffff';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function parseColorToRgb(raw: string): RgbColor | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const noHash = trimmed.replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(noHash)) {
    const r = parseInt((noHash[0] ?? '0') + (noHash[0] ?? '0'), 16);
    const g = parseInt((noHash[1] ?? '0') + (noHash[1] ?? '0'), 16);
    const b = parseInt((noHash[2] ?? '0') + (noHash[2] ?? '0'), 16);
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(noHash)) {
    return {
      r: parseInt(noHash.slice(0, 2), 16),
      g: parseInt(noHash.slice(2, 4), 16),
      b: parseInt(noHash.slice(4, 6), 16),
    };
  }

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)$/i.exec(trimmed);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      return { r, g, b };
    }
  }
  return null;
}

export function rgbToHex(rgb: RgbColor): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

/** Exact WCAG 2.1 §1.4.3 relative luminance (0 = darkest black, 1 = lightest white). */
export function getRelativeLuminance(rgb: RgbColor): number {
  const channel = (v: number) => {
    const s = clamp(v, 0, 255) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/** Exact WCAG 2.1 contrast ratio `(L1 + 0.05) / (L2 + 0.05)`, ranging from 1 to 21. */
export function getContrastRatio(fg: RgbColor, bg: RgbColor): number {
  const l1 = getRelativeLuminance(fg);
  const l2 = getRelativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Formats a contrast ratio without rounding up past a failing threshold (e.g. 4.499 -> 4.49:1). */
export function formatContrastRatio(ratio: number): string {
  const truncated = Math.floor((ratio + 1e-9) * 100) / 100;
  return `${truncated.toFixed(2).replace(/\.00$/, '')}:1`;
}

function rgbToHsl(rgb: RgbColor): { h: number; s: number; l: number } {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = ((h * 60) % 360 + 360) % 360;
  }
  return { h, s: s * 100, l: l * 100 };
}

function hslToRgb(h: number, sPercent: number, lPercent: number): RgbColor {
  const s = clamp(sPercent, 0, 100) / 100;
  const l = clamp(lPercent, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((((h % 360) + 360) % 360 / 60 % 2) - 1));
  const m = l - c / 2;

  const hue = ((h % 360) + 360) % 360;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) {
    r1 = c;
    g1 = x;
  } else if (hue < 120) {
    r1 = x;
    g1 = c;
  } else if (hue < 180) {
    g1 = c;
    b1 = x;
  } else if (hue < 240) {
    g1 = x;
    b1 = c;
  } else if (hue < 300) {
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

/**
 * Finds the nearest foreground shade (preserving hue and saturation) that meets `targetRatio`
 * against `bg`. Returns `null` if even pure black and pure white cannot meet `targetRatio`
 * (for example, 7:1 AAA against a mid-gray background like #777777).
 */
export function suggestAccessibleShade(
  fg: RgbColor,
  bg: RgbColor,
  targetRatio: number,
): WcagSuggestion | null {
  if (getContrastRatio(fg, bg) >= targetRatio) {
    const ratio = getContrastRatio(fg, bg);
    return {
      hex: rgbToHex(fg),
      ratio,
      formattedRatio: formatContrastRatio(ratio),
    };
  }

  const { h, s, l: origL } = rgbToHsl(fg);
  let bestRgb: RgbColor | null = null;
  let bestDelta = Infinity;

  // Sweep lightness at 0.25% resolution in both directions to find minimum perceptual jump
  for (let step = 0; step <= 400; step += 1) {
    const candidateL = step / 4;
    const candidateRgb = hslToRgb(h, s, candidateL);
    const ratio = getContrastRatio(candidateRgb, bg);
    if (ratio >= targetRatio) {
      const delta = Math.abs(candidateL - origL);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestRgb = candidateRgb;
      }
    }
  }

  if (bestRgb) {
    const ratio = getContrastRatio(bestRgb, bg);
    return {
      hex: rgbToHex(bestRgb),
      ratio,
      formattedRatio: formatContrastRatio(ratio),
    };
  }

  // Fallback to pure black or pure white if saturation prevented reaching extreme luminance
  const black: RgbColor = { r: 0, g: 0, b: 0 };
  const white: RgbColor = { r: 255, g: 255, b: 255 };
  const blackRatio = getContrastRatio(black, bg);
  const whiteRatio = getContrastRatio(white, bg);

  if (blackRatio >= targetRatio && blackRatio >= whiteRatio) {
    return { hex: '#000000', ratio: blackRatio, formattedRatio: formatContrastRatio(blackRatio) };
  }
  if (whiteRatio >= targetRatio) {
    return { hex: '#ffffff', ratio: whiteRatio, formattedRatio: formatContrastRatio(whiteRatio) };
  }

  return null;
}

/** Evaluates foreground & background inputs against all WCAG 2.1 contrast criteria. Never throws. */
export function evaluateWcagContrast(fgInput: string, bgInput: string): WcagEvaluation {
  const fg = parseColorToRgb(fgInput);
  const bg = parseColorToRgb(bgInput);

  const foregroundError = fg
    ? null
    : 'Enter a valid foreground color (e.g. #1e293b, #333, or rgb(30, 41, 59)).';
  const backgroundError = bg
    ? null
    : 'Enter a valid background color (e.g. #ffffff, #fff, or rgb(255, 255, 255)).';

  if (!fg || !bg) {
    return {
      foregroundHex: fg ? rgbToHex(fg) : DEFAULT_FOREGROUND,
      backgroundHex: bg ? rgbToHex(bg) : DEFAULT_BACKGROUND,
      foregroundError,
      backgroundError,
      ratio: null,
      formattedRatio: '—',
      aaNormal: false,
      aaaNormal: false,
      aaLarge: false,
      aaaLarge: false,
      aaUiComponents: false,
      overallGrade: 'Fail',
      aaSuggestion: null,
      aaaSuggestion: null,
    };
  }

  const ratio = getContrastRatio(fg, bg);
  const aaNormal = ratio >= 4.5;
  const aaaNormal = ratio >= 7.0;
  const aaLarge = ratio >= 3.0;
  const aaaLarge = ratio >= 4.5;
  const aaUiComponents = ratio >= 3.0;

  let overallGrade: WcagEvaluation['overallGrade'] = 'Fail';
  if (aaaNormal) overallGrade = 'AAA';
  else if (aaNormal) overallGrade = 'AA';
  else if (aaLarge) overallGrade = 'AA Large';

  return {
    foregroundHex: rgbToHex(fg),
    backgroundHex: rgbToHex(bg),
    foregroundError: null,
    backgroundError: null,
    ratio,
    formattedRatio: formatContrastRatio(ratio),
    aaNormal,
    aaaNormal,
    aaLarge,
    aaaLarge,
    aaUiComponents,
    overallGrade,
    aaSuggestion: aaNormal ? null : suggestAccessibleShade(fg, bg, 4.5),
    aaaSuggestion: aaaNormal ? null : suggestAccessibleShade(fg, bg, 7.0),
  };
}
