// Text to Image: the document model, layer operations, undo history, themes, layout maths, size caps and
// file names. Pure: no DOM, no canvas, no fonts. canvas.ts draws what this describes (D47).

// ---------------------------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------------------------

export const MAX_LAYERS = 20;
export const MAX_TEXT_LENGTH = 1000;
export const MIN_CANVAS_SIDE = 64;
export const MAX_CANVAS_SIDE = 8192;
export const MAX_COORDINATE = 8192;
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 1000;
export const MAX_PADDING = 1000;
export const HISTORY_LIMIT = 100;
/** Export caps, in the style of D38: per side and in total pixels of the final picture. */
export const MAX_EXPORT_SIDE = 8192;
export const MAX_EXPORT_PIXELS = 32_000_000;
/** Background image caps (checked from the file header before decoding). */
export const MAX_BG_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_BG_IMAGE_PIXELS = 50_000_000;
export const SNAP_THRESHOLD = 8;
export const FALLBACK_FILE_NAME = 'text-image';

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type FontWeight = 400 | 700;
export type Align = 'left' | 'center' | 'right';

export type FontId =
  | 'anton'
  | 'lilita-one'
  | 'pacifico'
  | 'caveat'
  | 'playfair-display'
  | 'nunito'
  | 'jetbrains-mono'
  | 'inter'
  | 'system-sans'
  | 'system-serif'
  | 'system-mono';

export interface FontDef {
  id: FontId;
  label: string;
  /** What it is good for, shown next to the name. */
  style: string;
  bundled: boolean;
  /** Weights that really exist; 700 on a 400-only font would be a faked bold, so it is not offered. */
  weights: readonly FontWeight[];
  /** CSS family name for bundled fonts (registered by fonts.ts), or the whole stack for system fonts. */
  family: string;
  /** Used after `family` while a bundled font loads, and for glyphs it lacks. */
  fallback: string;
}

export const FONT_CATALOG: readonly FontDef[] = [
  { id: 'anton', label: 'Anton', style: 'Meme, condensed', bundled: true, weights: [400], family: "'TTI Anton'", fallback: 'Impact, "Arial Narrow", sans-serif' },
  { id: 'lilita-one', label: 'Lilita One', style: 'Bold display', bundled: true, weights: [400], family: "'TTI Lilita One'", fallback: '"Arial Black", sans-serif' },
  { id: 'pacifico', label: 'Pacifico', style: 'Script', bundled: true, weights: [400], family: "'TTI Pacifico'", fallback: 'cursive' },
  { id: 'caveat', label: 'Caveat', style: 'Handwriting', bundled: true, weights: [400, 700], family: "'TTI Caveat'", fallback: 'cursive' },
  { id: 'playfair-display', label: 'Playfair Display', style: 'Serif', bundled: true, weights: [400, 700], family: "'TTI Playfair Display'", fallback: 'Georgia, serif' },
  { id: 'nunito', label: 'Nunito', style: 'Rounded sans', bundled: true, weights: [400, 700], family: "'TTI Nunito'", fallback: 'system-ui, sans-serif' },
  { id: 'jetbrains-mono', label: 'JetBrains Mono', style: 'Monospace', bundled: true, weights: [400, 700], family: "'TTI JetBrains Mono'", fallback: 'ui-monospace, Consolas, monospace' },
  { id: 'inter', label: 'Inter', style: 'Clean sans', bundled: true, weights: [400, 700], family: "'TTI Inter'", fallback: 'system-ui, sans-serif' },
  { id: 'system-sans', label: 'System sans', style: 'Your device font', bundled: false, weights: [400, 700], family: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', fallback: 'sans-serif' },
  { id: 'system-serif', label: 'System serif', style: 'Your device font', bundled: false, weights: [400, 700], family: 'Georgia, "Times New Roman", serif', fallback: 'serif' },
  { id: 'system-mono', label: 'System monospace', style: 'Your device font', bundled: false, weights: [400, 700], family: 'ui-monospace, Menlo, Consolas, monospace', fallback: 'monospace' },
];

export const DEFAULT_FONT_ID: FontId = 'inter';

export type Fill =
  | { kind: 'solid'; color: string }
  | { kind: 'gradient'; from: string; to: string; angle: number };

export interface Outline {
  enabled: boolean;
  color: string;
  width: number;
}

export interface Shadow {
  enabled: boolean;
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
}

export interface TextLayer {
  id: string;
  text: string;
  fontId: FontId;
  /** Pixels in canvas units (1×). */
  size: number;
  weight: FontWeight;
  letterSpacing: number;
  /** Multiplier of `size`. */
  lineHeight: number;
  align: Align;
  fill: Fill;
  outline: Outline;
  shadow: Shadow;
  /** 0–100. */
  opacity: number;
  /** Degrees, −180…180. */
  rotation: number;
  /** Offsets of the layer's centre from the canvas centre, in canvas units. */
  x: number;
  y: number;
  /** Wrap width in canvas units, or null to break only at line breaks. */
  boxWidth: number | null;
  visible: boolean;
}

export type Background =
  | { kind: 'solid'; color: string }
  | { kind: 'gradient'; from: string; to: string; angle: number }
  | { kind: 'transparent' }
  | { kind: 'image'; fit: 'cover' | 'contain'; color: string };

export type SizePreset = 'fit' | 'square' | 'story' | 'link' | 'banner' | 'custom';

export interface SizeSettings {
  preset: SizePreset;
  width: number;
  height: number;
}

export interface Doc {
  size: SizeSettings;
  background: Background;
  padding: number;
  radius: number;
  layers: TextLayer[];
}

export const SIZE_PRESETS: readonly { id: SizePreset; label: string; width: number; height: number }[] = [
  { id: 'fit', label: 'Fit to text', width: 0, height: 0 },
  { id: 'square', label: 'Square 1080 × 1080', width: 1080, height: 1080 },
  { id: 'story', label: 'Story 1080 × 1920', width: 1080, height: 1920 },
  { id: 'link', label: 'Link preview 1200 × 630', width: 1200, height: 630 },
  { id: 'banner', label: 'Banner 1500 × 500', width: 1500, height: 500 },
  { id: 'custom', label: 'Custom size', width: 0, height: 0 },
];

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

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

export function fontDef(id: string): FontDef {
  return FONT_CATALOG.find((font) => font.id === id) ?? (FONT_CATALOG.find((font) => font.id === DEFAULT_FONT_ID) as FontDef);
}

export function isFontId(value: unknown): value is FontId {
  return typeof value === 'string' && FONT_CATALOG.some((font) => font.id === value);
}

/** The CSS `font` shorthand for a layer's text, with the fallback stack. */
export function fontCss(style: { fontId: string; weight: number; size: number }): string {
  const def = fontDef(style.fontId);
  const weight = def.weights.includes(style.weight as FontWeight) ? style.weight : def.weights[0];
  return `${weight} ${style.size}px ${def.family}, ${def.fallback}`;
}

/** A weight the font really has (a request for 700 on a 400-only font gives 400). */
export function effectiveWeight(fontId: string, weight: number): FontWeight {
  const def = fontDef(fontId);
  return def.weights.includes(weight as FontWeight) ? (weight as FontWeight) : (def.weights[0] ?? 400);
}

// ---------------------------------------------------------------------------------------------
// Defaults and document creation
// ---------------------------------------------------------------------------------------------

export const DEFAULT_TEXT = 'Your text';

export function defaultLayer(id: string, overrides: Partial<TextLayer> = {}): TextLayer {
  return sanitizeLayer(
    {
      id,
      text: DEFAULT_TEXT,
      fontId: DEFAULT_FONT_ID,
      size: 120,
      weight: 700,
      letterSpacing: 0,
      lineHeight: 1.15,
      align: 'center',
      fill: { kind: 'solid', color: '#111827' },
      outline: { enabled: false, color: '#ffffff', width: 6 },
      shadow: { enabled: false, color: '#00000066', blur: 12, offsetX: 4, offsetY: 6 },
      opacity: 100,
      rotation: 0,
      x: 0,
      y: 0,
      boxWidth: null,
      visible: true,
    },
    overrides,
  );
}

export function createDocument(): Doc {
  return {
    size: { preset: 'fit', width: 1080, height: 1080 },
    background: { kind: 'solid', color: '#ffffff' },
    padding: 80,
    radius: 0,
    layers: [defaultLayer('l1')],
  };
}

function sanitizeFill(value: unknown, fallback: Fill): Fill {
  if (typeof value !== 'object' || value === null) return fallback;
  const fill = value as Record<string, unknown>;
  if (fill.kind === 'gradient') {
    const base = fallback.kind === 'gradient' ? fallback : { from: '#6366f1', to: '#ec4899', angle: 90 };
    return {
      kind: 'gradient',
      from: normalizeColor(fill.from, base.from),
      to: normalizeColor(fill.to, base.to),
      angle: clampNumber(fill.angle, 0, 360, base.angle),
    };
  }
  if (fill.kind === 'solid') {
    return { kind: 'solid', color: normalizeColor(fill.color, fallback.kind === 'solid' ? fallback.color : '#111827') };
  }
  return fallback;
}

function sanitizeOutline(value: unknown, fallback: Outline): Outline {
  if (typeof value !== 'object' || value === null) return fallback;
  const outline = value as Record<string, unknown>;
  return {
    enabled: typeof outline.enabled === 'boolean' ? outline.enabled : fallback.enabled,
    color: normalizeColor(outline.color, fallback.color),
    width: clampNumber(outline.width, 0, 100, fallback.width),
  };
}

function sanitizeShadow(value: unknown, fallback: Shadow): Shadow {
  if (typeof value !== 'object' || value === null) return fallback;
  const shadow = value as Record<string, unknown>;
  return {
    enabled: typeof shadow.enabled === 'boolean' ? shadow.enabled : fallback.enabled,
    color: normalizeColor(shadow.color, fallback.color),
    blur: clampNumber(shadow.blur, 0, 200, fallback.blur),
    offsetX: clampNumber(shadow.offsetX, -500, 500, fallback.offsetX),
    offsetY: clampNumber(shadow.offsetY, -500, 500, fallback.offsetY),
  };
}

/** Merges a patch into a layer and clamps every field, so no input can produce an invalid layer. */
export function sanitizeLayer(base: TextLayer | Partial<TextLayer>, patch: Partial<TextLayer> = {}): TextLayer {
  const merged: Partial<TextLayer> = { ...base, ...patch };
  const fontId = isFontId(merged.fontId) ? merged.fontId : DEFAULT_FONT_ID;
  const fallbackFill: Fill = (base.fill as Fill | undefined) ?? { kind: 'solid', color: '#111827' };
  const text = typeof merged.text === 'string' ? merged.text.replace(/\r\n?/g, '\n').slice(0, MAX_TEXT_LENGTH) : '';
  const rawBox = merged.boxWidth;
  return {
    id: typeof merged.id === 'string' && merged.id !== '' ? merged.id : 'l0',
    text,
    fontId,
    size: Math.round(clampNumber(merged.size, MIN_FONT_SIZE, MAX_FONT_SIZE, 120)),
    weight: effectiveWeight(fontId, merged.weight ?? 400),
    letterSpacing: clampNumber(merged.letterSpacing, -20, 100, 0),
    lineHeight: clampNumber(merged.lineHeight, 0.6, 3, 1.15),
    align: merged.align === 'left' || merged.align === 'right' ? merged.align : 'center',
    fill: sanitizeFill(merged.fill, fallbackFill),
    outline: sanitizeOutline(merged.outline, (base.outline as Outline | undefined) ?? { enabled: false, color: '#ffffff', width: 6 }),
    shadow: sanitizeShadow(merged.shadow, (base.shadow as Shadow | undefined) ?? { enabled: false, color: '#00000066', blur: 12, offsetX: 4, offsetY: 6 }),
    opacity: clampNumber(merged.opacity, 0, 100, 100),
    rotation: normalizeRotation(clampNumber(merged.rotation, -100000, 100000, 0)),
    x: clampNumber(merged.x, -MAX_COORDINATE, MAX_COORDINATE, 0),
    y: clampNumber(merged.y, -MAX_COORDINATE, MAX_COORDINATE, 0),
    boxWidth: rawBox === null || rawBox === undefined ? null : Math.round(clampNumber(rawBox, 40, MAX_CANVAS_SIDE, 600)),
    visible: typeof merged.visible === 'boolean' ? merged.visible : true,
  };
}

/** Folds any angle into −180…180. */
export function normalizeRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const folded = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return Object.is(folded, -0) ? 0 : folded;
}

export function sanitizeBackground(value: unknown, fallback: Background): Background {
  if (typeof value !== 'object' || value === null) return fallback;
  const bg = value as Record<string, unknown>;
  switch (bg.kind) {
    case 'transparent':
      return { kind: 'transparent' };
    case 'solid':
      return { kind: 'solid', color: normalizeColor(bg.color, fallback.kind === 'solid' ? fallback.color : '#ffffff') };
    case 'gradient': {
      const base = fallback.kind === 'gradient' ? fallback : { from: '#6366f1', to: '#ec4899', angle: 135 };
      return { kind: 'gradient', from: normalizeColor(bg.from, base.from), to: normalizeColor(bg.to, base.to), angle: clampNumber(bg.angle, 0, 360, base.angle) };
    }
    case 'image':
      return { kind: 'image', fit: bg.fit === 'contain' ? 'contain' : 'cover', color: normalizeColor(bg.color, '#111827') };
    default:
      return fallback;
  }
}

// ---------------------------------------------------------------------------------------------
// Layer operations (all return the same document object when nothing changes)
// ---------------------------------------------------------------------------------------------

export function nextLayerId(layers: readonly TextLayer[]): string {
  let max = 0;
  for (const layer of layers) {
    const match = /^l(\d+)$/.exec(layer.id);
    if (match?.[1]) max = Math.max(max, Number(match[1]));
  }
  return `l${max + 1}`;
}

export function findLayer(doc: Doc, id: string | null): TextLayer | null {
  if (id === null) return null;
  return doc.layers.find((layer) => layer.id === id) ?? null;
}

/** The id if the layer still exists, otherwise null (after an undo or a delete). */
export function normalizeSelection(doc: Doc, id: string | null): string | null {
  return findLayer(doc, id) ? id : null;
}

export function addLayer(doc: Doc, patch: Partial<TextLayer> = {}): { doc: Doc; id: string | null } {
  if (doc.layers.length >= MAX_LAYERS) return { doc, id: null };
  const id = nextLayerId(doc.layers);
  const offset = (doc.layers.length % 6) * 70;
  const layer = defaultLayer(id, { text: 'New text', size: 80, y: offset - 70, ...patch, id });
  return { doc: { ...doc, layers: [...doc.layers, layer] }, id };
}

export function duplicateLayer(doc: Doc, id: string): { doc: Doc; id: string | null } {
  const source = findLayer(doc, id);
  if (!source || doc.layers.length >= MAX_LAYERS) return { doc, id: null };
  const copyId = nextLayerId(doc.layers);
  const copy = sanitizeLayer(source, { id: copyId, x: source.x + 24, y: source.y + 24 });
  const index = doc.layers.findIndex((layer) => layer.id === id);
  const layers = [...doc.layers];
  layers.splice(index + 1, 0, copy);
  return { doc: { ...doc, layers }, id: copyId };
}

export function deleteLayer(doc: Doc, id: string): Doc {
  if (!findLayer(doc, id)) return doc;
  return { ...doc, layers: doc.layers.filter((layer) => layer.id !== id) };
}

/** Which layer to select after deleting `id`: the one that was above it, else below it, else none. */
export function selectionAfterDelete(doc: Doc, id: string): string | null {
  const index = doc.layers.findIndex((layer) => layer.id === id);
  if (index === -1) return null;
  const neighbour = doc.layers[index + 1] ?? doc.layers[index - 1];
  return neighbour ? neighbour.id : null;
}

export type MoveDirection = 'up' | 'down' | 'top' | 'bottom';

/** `up` means towards the front (later in the array). */
export function moveLayer(doc: Doc, id: string, direction: MoveDirection): Doc {
  const index = doc.layers.findIndex((layer) => layer.id === id);
  if (index === -1) return doc;
  const last = doc.layers.length - 1;
  const target = direction === 'up' ? Math.min(last, index + 1) : direction === 'down' ? Math.max(0, index - 1) : direction === 'top' ? last : 0;
  if (target === index) return doc;
  const layers = [...doc.layers];
  const [layer] = layers.splice(index, 1);
  if (!layer) return doc;
  layers.splice(target, 0, layer);
  return { ...doc, layers };
}

export function updateLayer(doc: Doc, id: string, patch: Partial<TextLayer>): Doc {
  const index = doc.layers.findIndex((layer) => layer.id === id);
  const current = doc.layers[index];
  if (index === -1 || !current) return doc;
  const next = sanitizeLayer(current, { ...patch, id: current.id });
  if (JSON.stringify(next) === JSON.stringify(current)) return doc;
  const layers = [...doc.layers];
  layers[index] = next;
  return { ...doc, layers };
}

export function setLayerVisible(doc: Doc, id: string, visible: boolean): Doc {
  return updateLayer(doc, id, { visible });
}

export function nudgeLayer(doc: Doc, id: string, dx: number, dy: number): Doc {
  const layer = findLayer(doc, id);
  if (!layer || !Number.isFinite(dx) || !Number.isFinite(dy)) return doc;
  return updateLayer(doc, id, { x: layer.x + dx, y: layer.y + dy });
}

export function updateBackground(doc: Doc, background: Background): Doc {
  const next = sanitizeBackground(background, doc.background);
  return JSON.stringify(next) === JSON.stringify(doc.background) ? doc : { ...doc, background: next };
}

export function setPadding(doc: Doc, padding: number): Doc {
  const next = Math.round(clampNumber(padding, 0, MAX_PADDING, doc.padding));
  return next === doc.padding ? doc : { ...doc, padding: next };
}

export function setRadius(doc: Doc, radius: number): Doc {
  const next = Math.round(clampNumber(radius, 0, 2000, doc.radius));
  return next === doc.radius ? doc : { ...doc, radius: next };
}

/** Picks a preset (its width and height replace the stored size) or switches to custom. */
export function setSizePreset(doc: Doc, preset: SizePreset): Doc {
  const def = SIZE_PRESETS.find((item) => item.id === preset);
  if (!def) return doc;
  const width = def.width > 0 ? def.width : doc.size.width;
  const height = def.height > 0 ? def.height : doc.size.height;
  if (doc.size.preset === preset && doc.size.width === width && doc.size.height === height) return doc;
  return { ...doc, size: { preset, width, height } };
}

/** Any edit of the width or height makes the size custom. */
export function setCustomSize(doc: Doc, width: number, height: number): Doc {
  const w = Math.round(clampNumber(width, MIN_CANVAS_SIDE, MAX_CANVAS_SIDE, doc.size.width));
  const h = Math.round(clampNumber(height, MIN_CANVAS_SIDE, MAX_CANVAS_SIDE, doc.size.height));
  if (doc.size.preset === 'custom' && doc.size.width === w && doc.size.height === h) return doc;
  return { ...doc, size: { preset: 'custom', width: w, height: h } };
}

// ---------------------------------------------------------------------------------------------
// Undo / redo
// ---------------------------------------------------------------------------------------------

export interface History<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
  /** The key of the last edit, so a run of the same kind (typing, a slider drag) is one step. */
  lastKey: string | null;
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], lastKey: null };
}

/**
 * Records a new state. With a `key` equal to the previous edit's key the state replaces the present one
 * (typing "YOLO" is one step, not four). Any new edit drops the redo branch. The past is bounded.
 */
export function commit<T>(history: History<T>, next: T, key: string | null = null, limit: number = HISTORY_LIMIT): History<T> {
  if (Object.is(next, history.present)) return history;
  if (key !== null && key === history.lastKey) return { ...history, present: next, future: [] };
  const bound = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : HISTORY_LIMIT));
  const past = [...history.past, history.present];
  while (past.length > bound) past.shift();
  return { past, present: next, future: [], lastKey: key };
}

/** The next edit starts a new step even if it has the same key (call after focus leaves a field or a drag ends). */
export function breakCoalescing<T>(history: History<T>): History<T> {
  return history.lastKey === null ? history : { ...history, lastKey: null };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future], lastKey: null };
}

export function redo<T>(history: History<T>): History<T> {
  const [next, ...rest] = history.future;
  if (next === undefined) return history;
  return { past: [...history.past, history.present], present: next, future: rest, lastKey: null };
}

// ---------------------------------------------------------------------------------------------
// Themes
// ---------------------------------------------------------------------------------------------

export interface Theme {
  id: string;
  name: string;
  /** Style fields applied to the layer(s); text, position, size and rotation stay as the user set them. */
  layer: Pick<TextLayer, 'fontId' | 'weight' | 'letterSpacing' | 'lineHeight' | 'fill' | 'outline' | 'shadow' | 'opacity'>;
  background: Exclude<Background, { kind: 'image' }>;
  /** Preview swatch for the theme button. */
  swatch: { background: string; color: string };
}

const noOutline: Outline = { enabled: false, color: '#ffffff', width: 6 };
const noShadow: Shadow = { enabled: false, color: '#00000066', blur: 12, offsetX: 4, offsetY: 6 };

export const THEMES: readonly Theme[] = [
  {
    id: 'minimal',
    name: 'Minimal',
    layer: { fontId: 'inter', weight: 700, letterSpacing: -1, lineHeight: 1.1, fill: { kind: 'solid', color: '#111827' }, outline: noOutline, shadow: noShadow, opacity: 100 },
    background: { kind: 'solid', color: '#ffffff' },
    swatch: { background: '#ffffff', color: '#111827' },
  },
  {
    id: 'neon',
    name: 'Neon glow',
    layer: { fontId: 'pacifico', weight: 400, letterSpacing: 2, lineHeight: 1.2, fill: { kind: 'solid', color: '#ffffff' }, outline: noOutline, shadow: { enabled: true, color: '#ff2bd6', blur: 40, offsetX: 0, offsetY: 0 }, opacity: 100 },
    background: { kind: 'solid', color: '#0b0720' },
    swatch: { background: '#0b0720', color: '#ff7ae8' },
  },
  {
    id: 'meme',
    name: 'Meme',
    layer: { fontId: 'anton', weight: 400, letterSpacing: 1, lineHeight: 1.05, fill: { kind: 'solid', color: '#ffffff' }, outline: { enabled: true, color: '#000000', width: 8 }, shadow: noShadow, opacity: 100 },
    background: { kind: 'solid', color: '#3b3b3b' },
    swatch: { background: '#3b3b3b', color: '#ffffff' },
  },
  {
    id: 'retro',
    name: 'Retro',
    layer: { fontId: 'lilita-one', weight: 400, letterSpacing: 2, lineHeight: 1.1, fill: { kind: 'gradient', from: '#ffd23f', to: '#ff5e5b', angle: 180 }, outline: { enabled: true, color: '#2d1b4e', width: 5 }, shadow: { enabled: true, color: '#2d1b4e', blur: 0, offsetX: 8, offsetY: 8 }, opacity: 100 },
    background: { kind: 'gradient', from: '#fff1d6', to: '#ffc2a1', angle: 180 },
    swatch: { background: '#ffd9b0', color: '#ff5e5b' },
  },
  {
    id: 'gradient-pop',
    name: 'Gradient pop',
    layer: { fontId: 'nunito', weight: 700, letterSpacing: 0, lineHeight: 1.1, fill: { kind: 'solid', color: '#ffffff' }, outline: noOutline, shadow: { enabled: true, color: '#00000055', blur: 24, offsetX: 0, offsetY: 8 }, opacity: 100 },
    background: { kind: 'gradient', from: '#7c3aed', to: '#ec4899', angle: 135 },
    swatch: { background: '#a855c8', color: '#ffffff' },
  },
  {
    id: 'chalkboard',
    name: 'Chalkboard',
    layer: { fontId: 'caveat', weight: 700, letterSpacing: 1, lineHeight: 1.1, fill: { kind: 'solid', color: '#f1f5e9' }, outline: noOutline, shadow: { enabled: true, color: '#ffffff44', blur: 6, offsetX: 0, offsetY: 0 }, opacity: 92 },
    background: { kind: 'solid', color: '#26332d' },
    swatch: { background: '#26332d', color: '#f1f5e9' },
  },
  {
    id: 'sticker',
    name: 'Sticker',
    layer: { fontId: 'lilita-one', weight: 400, letterSpacing: 1, lineHeight: 1.05, fill: { kind: 'solid', color: '#ff4d8d' }, outline: { enabled: true, color: '#ffffff', width: 14 }, shadow: { enabled: true, color: '#00000066', blur: 14, offsetX: 0, offsetY: 8 }, opacity: 100 },
    background: { kind: 'transparent' },
    swatch: { background: '#e5e7eb', color: '#ff4d8d' },
  },
  {
    id: 'outline',
    name: 'Outline',
    layer: { fontId: 'anton', weight: 400, letterSpacing: 4, lineHeight: 1.05, fill: { kind: 'solid', color: '#111827' }, outline: { enabled: true, color: '#fbbf24', width: 5 }, shadow: noShadow, opacity: 100 },
    background: { kind: 'solid', color: '#111827' },
    swatch: { background: '#111827', color: '#fbbf24' },
  },
  {
    id: 'elegant',
    name: 'Elegant',
    layer: { fontId: 'playfair-display', weight: 700, letterSpacing: 3, lineHeight: 1.2, fill: { kind: 'gradient', from: '#f6e7b4', to: '#c9a24a', angle: 180 }, outline: noOutline, shadow: noShadow, opacity: 100 },
    background: { kind: 'solid', color: '#0d0d0d' },
    swatch: { background: '#0d0d0d', color: '#d9b95c' },
  },
  {
    id: 'terminal',
    name: 'Terminal',
    layer: { fontId: 'jetbrains-mono', weight: 700, letterSpacing: 0, lineHeight: 1.25, fill: { kind: 'solid', color: '#4ade80' }, outline: noOutline, shadow: { enabled: true, color: '#4ade80', blur: 16, offsetX: 0, offsetY: 0 }, opacity: 100 },
    background: { kind: 'solid', color: '#06120a' },
    swatch: { background: '#06120a', color: '#4ade80' },
  },
];

/**
 * Applies a theme to the selected layer, or to every layer when none is selected, and replaces the
 * background (a picture background is kept: the user chose that picture on purpose).
 * The result is one new document, so it is one undo step.
 */
export function applyTheme(doc: Doc, themeId: string, selectedId: string | null): Doc {
  const theme = THEMES.find((item) => item.id === themeId);
  if (!theme) return doc;
  const target = findLayer(doc, selectedId);
  const layers = doc.layers.map((layer) => (target === null || layer.id === target.id ? sanitizeLayer(layer, { ...theme.layer, id: layer.id }) : layer));
  const background = doc.background.kind === 'image' ? doc.background : sanitizeBackground(theme.background, doc.background);
  return { ...doc, layers, background };
}

// ---------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------

export interface MeasureFont {
  fontId: FontId;
  weight: FontWeight;
  size: number;
  letterSpacing: number;
}

/** Width in canvas units of one line of text, including its letter spacing. */
export type Measure = (text: string, font: MeasureFont) => number;

/** Splits into user-perceived characters, so an emoji (even a family emoji) is never cut in half. */
export function splitGraphemes(text: string): string[] {
  if (text === '') return [];
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: 'grapheme' }) => { segment(input: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Segmenter) return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment);
  return Array.from(text);
}

export interface TextLayout {
  lines: string[];
  lineHeightPx: number;
  /** Width of the text box: the wrap width, or the longest line. */
  width: number;
  height: number;
  /** Extra room around the box that the outline needs. */
  bleed: number;
}

function wrapParagraph(paragraph: string, maxWidth: number, measure: (text: string) => number): string[] {
  if (paragraph === '') return [''];
  const words = paragraph.split(' ');
  const lines: string[] = [];
  let current = '';
  const pushLong = (word: string) => {
    let piece = '';
    for (const grapheme of splitGraphemes(word)) {
      if (piece !== '' && measure(piece + grapheme) > maxWidth) {
        lines.push(piece);
        piece = grapheme;
      } else {
        piece += grapheme;
      }
    }
    current = piece;
  };
  for (const word of words) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (measure(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current !== '') lines.push(current);
    current = '';
    if (measure(word) <= maxWidth) current = word;
    else pushLong(word);
  }
  lines.push(current);
  return lines;
}

/** Breaks a layer's text into lines (at line breaks, and at spaces or inside long words when it has a wrap width). */
export function breakLines(text: string, maxWidth: number | null, measure: (text: string) => number): string[] {
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');
  if (maxWidth === null || !Number.isFinite(maxWidth) || maxWidth <= 0) return paragraphs;
  return paragraphs.flatMap((paragraph) => wrapParagraph(paragraph, maxWidth, measure));
}

export function layoutLayer(layer: TextLayer, measure: Measure): TextLayout {
  const font: MeasureFont = { fontId: layer.fontId, weight: layer.weight, size: layer.size, letterSpacing: layer.letterSpacing };
  const measureLine = (text: string) => {
    const width = measure(text, font);
    return Number.isFinite(width) && width > 0 ? width : 0;
  };
  const lines = breakLines(layer.text, layer.boxWidth, measureLine);
  const widest = lines.reduce((max, line) => Math.max(max, measureLine(line)), 0);
  const lineHeightPx = layer.size * layer.lineHeight;
  const width = layer.boxWidth !== null ? Math.max(layer.boxWidth, 1) : Math.max(widest, 1);
  return { lines, lineHeightPx, width, height: Math.max(lines.length, 1) * lineHeightPx, bleed: layer.outline.enabled ? layer.outline.width : 0 };
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The rectangle that holds a layer (rotation included), relative to the canvas centre. */
export function layerBounds(layer: TextLayer, layout: TextLayout): Bounds {
  const halfW = layout.width / 2 + layout.bleed;
  const halfH = layout.height / 2 + layout.bleed;
  const rad = (layer.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const extentX = halfW * cos + halfH * sin;
  const extentY = halfW * sin + halfH * cos;
  return { minX: layer.x - extentX, maxX: layer.x + extentX, minY: layer.y - extentY, maxY: layer.y + extentY };
}

/** The layers a drawing or a fit-to-text size should consider: visible ones with some text. */
export function drawableLayers(doc: Doc): TextLayer[] {
  return doc.layers.filter((layer) => layer.visible && layer.text.trim() !== '');
}

export interface CanvasSize {
  width: number;
  height: number;
}

/**
 * The canvas size in canvas units. A preset or custom size is used as stored. "Fit to text" grows around
 * the centre until every drawable layer plus the padding fits, so the centre stays the origin.
 */
export function resolveCanvasSize(doc: Doc, layouts: ReadonlyMap<string, TextLayout>): CanvasSize {
  if (doc.size.preset !== 'fit') {
    return {
      width: Math.round(clampNumber(doc.size.width, MIN_CANVAS_SIDE, MAX_CANVAS_SIDE, 1080)),
      height: Math.round(clampNumber(doc.size.height, MIN_CANVAS_SIDE, MAX_CANVAS_SIDE, 1080)),
    };
  }
  let halfX = 0;
  let halfY = 0;
  for (const layer of drawableLayers(doc)) {
    const layout = layouts.get(layer.id);
    if (!layout) continue;
    const bounds = layerBounds(layer, layout);
    halfX = Math.max(halfX, Math.abs(bounds.minX), Math.abs(bounds.maxX));
    halfY = Math.max(halfY, Math.abs(bounds.minY), Math.abs(bounds.maxY));
  }
  const width = Math.ceil(halfX * 2 + doc.padding * 2);
  const height = Math.ceil(halfY * 2 + doc.padding * 2);
  return {
    width: Math.round(clampNumber(width, MIN_CANVAS_SIDE, MAX_CANVAS_SIDE, MIN_CANVAS_SIDE)),
    height: Math.round(clampNumber(height, MIN_CANVAS_SIDE, MAX_CANVAS_SIDE, MIN_CANVAS_SIDE)),
  };
}

/** The topmost visible layer under a point (relative to the canvas centre), or null. */
export function hitTest(doc: Doc, layouts: ReadonlyMap<string, TextLayout>, px: number, py: number): string | null {
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  for (let index = doc.layers.length - 1; index >= 0; index -= 1) {
    const layer = doc.layers[index];
    if (!layer || !layer.visible) continue;
    const layout = layouts.get(layer.id);
    if (!layout) continue;
    const rad = (-layer.rotation * Math.PI) / 180;
    const dx = px - layer.x;
    const dy = py - layer.y;
    const localX = dx * Math.cos(rad) - dy * Math.sin(rad);
    const localY = dx * Math.sin(rad) + dy * Math.cos(rad);
    if (Math.abs(localX) <= layout.width / 2 + layout.bleed && Math.abs(localY) <= layout.height / 2 + layout.bleed) return layer.id;
  }
  return null;
}

export interface Snap {
  x: number;
  y: number;
  snappedX: boolean;
  snappedY: boolean;
}

/** Pulls a position onto the canvas centre lines when it is within `threshold` of them. */
export function snapToCentre(x: number, y: number, threshold: number = SNAP_THRESHOLD): Snap {
  const limit = Number.isFinite(threshold) && threshold > 0 ? threshold : 0;
  const snappedX = Number.isFinite(x) && Math.abs(x) <= limit;
  const snappedY = Number.isFinite(y) && Math.abs(y) <= limit;
  return { x: snappedX ? 0 : x, y: snappedY ? 0 : y, snappedX, snappedY };
}

/** The start and end of a gradient line across a box, with CSS angles (0° = up, 90° = right). */
export function gradientLine(width: number, height: number, angleDeg: number): { x0: number; y0: number; x1: number; y1: number } {
  const rad = (clampNumber(angleDeg, -100000, 100000, 0) * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  return { x0: -dx * half, y0: -dy * half, x1: dx * half, y1: dy * half };
}

/** A rectangle for the background image: `cover` fills the canvas (and crops), `contain` fits inside it. */
export function imageFitRect(imageWidth: number, imageHeight: number, canvasWidth: number, canvasHeight: number, fit: 'cover' | 'contain'): { x: number; y: number; width: number; height: number } {
  if (!(imageWidth > 0) || !(imageHeight > 0) || !(canvasWidth > 0) || !(canvasHeight > 0)) return { x: 0, y: 0, width: Math.max(canvasWidth, 0), height: Math.max(canvasHeight, 0) };
  const scale = fit === 'cover' ? Math.max(canvasWidth / imageWidth, canvasHeight / imageHeight) : Math.min(canvasWidth / imageWidth, canvasHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { x: (canvasWidth - width) / 2, y: (canvasHeight - height) / 2, width, height };
}

/** A sentence for the canvas's accessible name. */
export function describeCanvas(doc: Doc, size: CanvasSize): string {
  const texts = drawableLayers(doc).map((layer) => layer.text.replace(/\s+/g, ' ').trim());
  const count = texts.length;
  if (count === 0) return `Empty design, ${size.width} by ${size.height} pixels. Add text to see it here.`;
  const shown = texts.slice(0, 3).map((text) => (text.length > 60 ? `${text.slice(0, 57)}...` : text));
  return `Design, ${size.width} by ${size.height} pixels, with ${count} text ${count === 1 ? 'layer' : 'layers'}: ${shown.join(' / ')}${count > 3 ? ' and more' : ''}.`;
}

// ---------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------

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

/** A safe file name from the first line of the first drawable layer; emoji or symbols alone give a fallback. */
export function exportFileName(doc: Doc, extension: string): string {
  const safeExtension = /^[a-z0-9]{2,5}$/.test(extension) ? extension : 'png';
  const source = drawableLayers(doc)[0]?.text ?? '';
  const firstLine = source.split('\n').find((line) => line.trim() !== '') ?? '';
  const base = firstLine
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return `${base === '' ? FALLBACK_FILE_NAME : base}.${safeExtension}`;
}

// ---------------------------------------------------------------------------------------------
// Background image checks
// ---------------------------------------------------------------------------------------------

export const BG_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'] as const;

function u16le(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}
function u24le(bytes: Uint8Array, at: number): number {
  return u16le(bytes, at) | ((bytes[at + 2] ?? 0) << 16);
}
function u32be(bytes: Uint8Array, at: number): number {
  return (((bytes[at] ?? 0) << 24) | ((bytes[at + 1] ?? 0) << 16) | ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0)) >>> 0;
}
function ascii(bytes: Uint8Array, at: number, length: number): string {
  return String.fromCharCode(...Array.from(bytes.subarray(at, at + length)));
}

/** Reads the pixel size from a PNG, JPEG, GIF, BMP or WebP header without decoding it; null if not one of those. */
export function sniffImageSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
  if (bytes.length >= 10 && ascii(bytes, 0, 3) === 'GIF') return { width: u16le(bytes, 6), height: u16le(bytes, 8) };
  if (bytes.length >= 26 && ascii(bytes, 0, 2) === 'BM') return { width: u16le(bytes, 18) | (u16le(bytes, 20) << 16), height: Math.abs((u16le(bytes, 22) | (u16le(bytes, 24) << 16)) | 0) };
  if (bytes.length >= 30 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const kind = ascii(bytes, 12, 4);
    if (kind === 'VP8X') return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
    if (kind === 'VP8 ') return { width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = (bytes[21] ?? 0) | ((bytes[22] ?? 0) << 8) | ((bytes[23] ?? 0) << 16) | ((bytes[24] ?? 0) << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) {
        at += 1;
        continue;
      }
      const marker = bytes[at + 1] ?? 0;
      if (marker === 0xff) {
        at += 1;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: ((bytes[at + 5] ?? 0) << 8) | (bytes[at + 6] ?? 0), width: ((bytes[at + 7] ?? 0) << 8) | (bytes[at + 8] ?? 0) };
      }
      const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
      at += 2 + Math.max(length, 2);
    }
  }
  return null;
}

/** A plain-language problem with a candidate background image, or null if it may be decoded. */
export function backgroundImageProblem(file: { name: string; type: string; size: number }, header: { width: number; height: number } | null): string | null {
  if (!(BG_IMAGE_TYPES as readonly string[]).includes(file.type)) return `${file.name} is not a PNG, JPEG, WebP, GIF or BMP picture.`;
  if (file.size > MAX_BG_IMAGE_BYTES) return `${file.name} is ${(file.size / 1048576).toFixed(0)} MB. The limit for a background picture is ${MAX_BG_IMAGE_BYTES / 1048576} MB.`;
  if (file.size === 0) return `${file.name} is empty.`;
  if (!header || !(header.width > 0) || !(header.height > 0)) return `${file.name} could not be read as a picture. It may be damaged.`;
  const pixels = header.width * header.height;
  if (pixels > MAX_BG_IMAGE_PIXELS) return `${file.name} is ${header.width} × ${header.height} px (${(pixels / 1_000_000).toFixed(1)} MP). The limit is ${MAX_BG_IMAGE_PIXELS / 1_000_000} MP; shrink it first.`;
  return null;
}
