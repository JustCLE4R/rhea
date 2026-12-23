// Small number, colour, angle and gradient helpers shared by the canvas editors (Text to Image, Photo
// Collage; D72). Pure: no DOM, so a tool's logic.ts may import it.

/** A finite number clamped to a range; anything else (NaN, strings, undefined) gives `fallback`. */
export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Only `#rgb`, `#rrggbb` and `#rrggbbaa` are accepted, so a colour is never an arbitrary CSS string. */
export function normalizeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX_COLOR.test(value.trim()) ? value.trim().toLowerCase() : fallback;
}

/** Folds any angle into −180…180. */
export function normalizeRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const folded = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return Object.is(folded, -0) ? 0 : folded;
}

/** The start and end of a gradient line across a box, with CSS angles (0° = up, 90° = right). */
export function gradientLine(width: number, height: number, angleDeg: number): { x0: number; y0: number; x1: number; y1: number } {
  const rad = (clampNumber(angleDeg, -100000, 100000, 0) * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  return { x0: -dx * half, y0: -dy * half, x1: dx * half, y1: dy * half };
}
