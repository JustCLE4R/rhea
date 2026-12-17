import { describe, expect, it } from 'vitest';
import {
  BG_IMAGE_TYPES,
  DEFAULT_FONT_ID,
  EXPORT_FORMATS,
  EXPORT_SCALES,
  FALLBACK_FILE_NAME,
  FONT_CATALOG,
  HISTORY_LIMIT,
  MAX_BG_IMAGE_BYTES,
  MAX_BG_IMAGE_PIXELS,
  MAX_CANVAS_SIDE,
  MAX_EXPORT_PIXELS,
  MAX_EXPORT_SIDE,
  MAX_LAYERS,
  MAX_TEXT_LENGTH,
  MIN_CANVAS_SIDE,
  SIZE_PRESETS,
  THEMES,
  addLayer,
  applyTheme,
  backgroundImageProblem,
  breakCoalescing,
  breakLines,
  canRedo,
  canUndo,
  clampNumber,
  commit,
  createDocument,
  createHistory,
  defaultLayer,
  deleteLayer,
  describeCanvas,
  drawableLayers,
  duplicateLayer,
  effectiveWeight,
  exportFileName,
  exportFormat,
  findLayer,
  fontCss,
  fontDef,
  gradientLine,
  hitTest,
  imageFitRect,
  isFontId,
  layerBounds,
  layoutLayer,
  moveLayer,
  nextLayerId,
  normalizeColor,
  normalizeRotation,
  normalizeSelection,
  nudgeLayer,
  planExport,
  redo,
  resolveCanvasSize,
  sanitizeBackground,
  sanitizeLayer,
  selectionAfterDelete,
  setCustomSize,
  setLayerVisible,
  setPadding,
  setRadius,
  setSizePreset,
  sniffImageSize,
  snapToCentre,
  splitGraphemes,
  undo,
  updateBackground,
  updateLayer,
  type Doc,
  type Measure,
  type TextLayout,
} from './logic';

/** Every character is 10 px wide at size 10 (so width = chars × size), with letter spacing added per character. */
const stub: Measure = (text, font) => Array.from(text).length * (font.size + font.letterSpacing);

function layoutsFor(doc: Doc): Map<string, TextLayout> {
  return new Map(doc.layers.map((layer) => [layer.id, layoutLayer(layer, stub)]));
}

function docWith(texts: string[]): Doc {
  let doc = { ...createDocument(), layers: [] as Doc['layers'] };
  for (const text of texts) doc = addLayer(doc, { text }).doc;
  return doc;
}

describe('helpers', () => {
  it('clampNumber clamps, and rejects non-numbers', () => {
    expect(clampNumber(5, 0, 10, 1)).toBe(5);
    expect(clampNumber(-5, 0, 10, 1)).toBe(0);
    expect(clampNumber(50, 0, 10, 1)).toBe(10);
    expect(clampNumber(Number.NaN, 0, 10, 1)).toBe(1);
    expect(clampNumber(Infinity, 0, 10, 1)).toBe(1);
    expect(clampNumber('5', 0, 10, 1)).toBe(1);
    expect(clampNumber(undefined, 0, 10, 1)).toBe(1);
  });

  it('normalizeColor accepts only hex colours', () => {
    expect(normalizeColor('#FFF', '#000000')).toBe('#fff');
    expect(normalizeColor(' #11223344 ', '#000000')).toBe('#11223344');
    expect(normalizeColor('red', '#000000')).toBe('#000000');
    expect(normalizeColor('url(javascript:alert(1))', '#000000')).toBe('#000000');
    expect(normalizeColor('#12345', '#000000')).toBe('#000000');
    expect(normalizeColor(42, '#abcdef')).toBe('#abcdef');
    expect(normalizeColor('', '#abcdef')).toBe('#abcdef');
  });

  it('font helpers fall back for unknown ids and weights', () => {
    expect(fontDef('nope').id).toBe(DEFAULT_FONT_ID);
    expect(isFontId('anton')).toBe(true);
    expect(isFontId('Comic Sans')).toBe(false);
    expect(isFontId(null)).toBe(false);
    expect(effectiveWeight('anton', 700)).toBe(400);
    expect(effectiveWeight('inter', 700)).toBe(700);
    expect(effectiveWeight('inter', 123)).toBe(400);
    expect(fontCss({ fontId: 'anton', weight: 700, size: 50 })).toMatch(/^400 50px 'TTI Anton'/);
    expect(fontCss({ fontId: 'unknown', weight: 700, size: 20 })).toContain('TTI Inter');
  });

  it('the catalogue has 8 bundled fonts plus system stacks', () => {
    expect(FONT_CATALOG.filter((font) => font.bundled)).toHaveLength(8);
    expect(FONT_CATALOG.filter((font) => !font.bundled).length).toBeGreaterThanOrEqual(3);
  });

  it('normalizeRotation folds into -180..180', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(190)).toBe(-170);
    expect(normalizeRotation(-190)).toBe(170);
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(Number.NaN)).toBe(0);
    expect(Object.is(normalizeRotation(-360), -0)).toBe(false);
  });
});

describe('sanitizeLayer and sanitizeBackground', () => {
  it('clamps both ends of every numeric field', () => {
    const low = sanitizeLayer({}, { size: -5, letterSpacing: -999, lineHeight: 0, opacity: -1, x: -1e9, y: -1e9, boxWidth: 1 });
    expect(low.size).toBe(8);
    expect(low.letterSpacing).toBe(-20);
    expect(low.lineHeight).toBe(0.6);
    expect(low.opacity).toBe(0);
    expect(low.x).toBe(-8192);
    expect(low.boxWidth).toBe(40);
    const high = sanitizeLayer({}, { size: 99999, letterSpacing: 999, lineHeight: 99, opacity: 999, x: 1e9, y: 1e9, boxWidth: 1e9 });
    expect(high.size).toBe(1000);
    expect(high.letterSpacing).toBe(100);
    expect(high.lineHeight).toBe(3);
    expect(high.opacity).toBe(100);
    expect(high.y).toBe(8192);
    expect(high.boxWidth).toBe(MAX_CANVAS_SIDE);
  });

  it('caps the text length and normalises line breaks', () => {
    expect(sanitizeLayer({}, { text: 'a'.repeat(MAX_TEXT_LENGTH + 50) }).text).toHaveLength(MAX_TEXT_LENGTH);
    expect(sanitizeLayer({}, { text: 'a\r\nb\rc' }).text).toBe('a\nb\nc');
  });

  it('repairs malformed input without throwing', () => {
    const bad = sanitizeLayer({}, { fontId: 'bad' as never, align: 'justify' as never, fill: { kind: 'plaid' } as never, outline: 5 as never, shadow: null as never, text: 5 as never, weight: 900 as never });
    expect(bad.fontId).toBe(DEFAULT_FONT_ID);
    expect(bad.align).toBe('center');
    expect(bad.fill.kind).toBe('solid');
    expect(bad.text).toBe('');
    expect(bad.weight).toBe(400);
    expect(bad.id).toBe('l0');
    expect(() => sanitizeLayer(null as never)).toThrow();
  });

  it('keeps a gradient and falls back per colour', () => {
    const layer = sanitizeLayer({}, { fill: { kind: 'gradient', from: 'nope', to: '#fff', angle: 999 } });
    expect(layer.fill).toEqual({ kind: 'gradient', from: '#6366f1', to: '#fff', angle: 360 });
  });

  it('sanitizeBackground handles every kind and garbage', () => {
    const fallback = { kind: 'solid', color: '#123456' } as const;
    expect(sanitizeBackground({ kind: 'transparent' }, fallback)).toEqual({ kind: 'transparent' });
    expect(sanitizeBackground({ kind: 'solid', color: 'x' }, fallback)).toEqual(fallback);
    expect(sanitizeBackground({ kind: 'gradient', from: '#000', to: '#fff', angle: -5 }, fallback)).toEqual({ kind: 'gradient', from: '#000', to: '#fff', angle: 0 });
    expect(sanitizeBackground({ kind: 'image', fit: 'weird' }, fallback)).toEqual({ kind: 'image', fit: 'cover', color: '#111827' });
    expect(sanitizeBackground({ kind: 'image', fit: 'contain', color: '#fff' }, fallback)).toEqual({ kind: 'image', fit: 'contain', color: '#fff' });
    expect(sanitizeBackground(null, fallback)).toBe(fallback);
    expect(sanitizeBackground('solid', fallback)).toBe(fallback);
    expect(sanitizeBackground({ kind: 'nope' }, fallback)).toBe(fallback);
  });
});

describe('document and layer operations', () => {
  it('createDocument starts with the "Your text" layer', () => {
    const doc = createDocument();
    expect(doc.layers).toHaveLength(1);
    expect(doc.layers[0]?.text).toBe('Your text');
    expect(doc.size.preset).toBe('fit');
    expect(defaultLayer('x').id).toBe('x');
  });

  it('adds layers with unique ids up to the cap', () => {
    let doc = createDocument();
    for (let i = 0; i < MAX_LAYERS - 1; i += 1) {
      const result = addLayer(doc);
      expect(result.id).not.toBeNull();
      doc = result.doc;
    }
    expect(doc.layers).toHaveLength(MAX_LAYERS);
    expect(new Set(doc.layers.map((layer) => layer.id)).size).toBe(MAX_LAYERS);
    const over = addLayer(doc);
    expect(over.id).toBeNull();
    expect(over.doc).toBe(doc);
  });

  it('nextLayerId skips used ids and ignores odd ids', () => {
    expect(nextLayerId([])).toBe('l1');
    expect(nextLayerId([defaultLayer('l7'), defaultLayer('custom')])).toBe('l8');
  });

  it('findLayer and normalizeSelection', () => {
    const doc = createDocument();
    expect(findLayer(doc, 'l1')?.id).toBe('l1');
    expect(findLayer(doc, 'zz')).toBeNull();
    expect(findLayer(doc, null)).toBeNull();
    expect(normalizeSelection(doc, 'l1')).toBe('l1');
    expect(normalizeSelection(doc, 'zz')).toBeNull();
    expect(normalizeSelection(doc, null)).toBeNull();
  });

  it('duplicates just above the original, offset, and respects the cap', () => {
    const doc = docWith(['a', 'b']);
    const result = duplicateLayer(doc, 'l1');
    expect(result.doc.layers.map((layer) => layer.text)).toEqual(['a', 'a', 'b']);
    expect(result.id).toBe('l3');
    const copy = findLayer(result.doc, 'l3');
    const original = findLayer(doc, 'l1');
    expect(copy?.x).toBe((original?.x ?? 0) + 24);
    expect(duplicateLayer(doc, 'nope').id).toBeNull();
    let full = createDocument();
    while (full.layers.length < MAX_LAYERS) full = addLayer(full).doc;
    expect(duplicateLayer(full, 'l1').id).toBeNull();
  });

  it('deletes the selected, a middle and the last layer', () => {
    const doc = docWith(['a', 'b', 'c']);
    expect(selectionAfterDelete(doc, 'l2')).toBe('l3');
    expect(selectionAfterDelete(doc, 'l3')).toBe('l2');
    expect(selectionAfterDelete(doc, 'nope')).toBeNull();
    const without = deleteLayer(doc, 'l2');
    expect(without.layers.map((layer) => layer.id)).toEqual(['l1', 'l3']);
    expect(deleteLayer(doc, 'nope')).toBe(doc);
    const empty = deleteLayer(deleteLayer(deleteLayer(doc, 'l1'), 'l2'), 'l3');
    expect(empty.layers).toEqual([]);
    expect(selectionAfterDelete(docWith(['only']), 'l1')).toBeNull();
    expect(describeCanvas(empty, { width: 100, height: 100 })).toContain('Empty design');
  });

  it('reorders in all four directions and stops at the ends', () => {
    const doc = docWith(['a', 'b', 'c']);
    const ids = (value: Doc) => value.layers.map((layer) => layer.id).join('');
    expect(ids(moveLayer(doc, 'l1', 'up'))).toBe('l2l1l3');
    expect(ids(moveLayer(doc, 'l3', 'up'))).toBe(ids(doc));
    expect(moveLayer(doc, 'l3', 'up')).toBe(doc);
    expect(ids(moveLayer(doc, 'l3', 'down'))).toBe('l1l3l2');
    expect(moveLayer(doc, 'l1', 'down')).toBe(doc);
    expect(ids(moveLayer(doc, 'l1', 'top'))).toBe('l2l3l1');
    expect(ids(moveLayer(doc, 'l3', 'bottom'))).toBe('l3l1l2');
    expect(moveLayer(doc, 'nope', 'up')).toBe(doc);
  });

  it('updates, restyles, hides and nudges; unchanged edits return the same document', () => {
    const doc = createDocument();
    expect(updateLayer(doc, 'l1', { text: 'Hi', size: 99999 }).layers[0]?.size).toBe(1000);
    expect(updateLayer(doc, 'l1', { text: 'Your text' })).toBe(doc);
    expect(updateLayer(doc, 'nope', { text: 'x' })).toBe(doc);
    expect(updateLayer(doc, 'l1', { id: 'hacked' }).layers[0]?.id).toBe('l1');
    expect(setLayerVisible(doc, 'l1', false).layers[0]?.visible).toBe(false);
    expect(setLayerVisible(doc, 'l1', true)).toBe(doc);
    expect(nudgeLayer(doc, 'l1', 5, -3).layers[0]).toMatchObject({ x: 5, y: -3 });
    expect(nudgeLayer(doc, 'nope', 5, 5)).toBe(doc);
    expect(nudgeLayer(doc, 'l1', Number.NaN, 5)).toBe(doc);
    expect(nudgeLayer(nudgeLayer(doc, 'l1', 8190, 0), 'l1', 100, 0).layers[0]?.x).toBe(8192);
  });

  it('background, padding, radius and size settings clamp and ignore no-ops', () => {
    const doc = createDocument();
    expect(updateBackground(doc, { kind: 'solid', color: '#ffffff' })).toBe(doc);
    expect(updateBackground(doc, { kind: 'transparent' }).background.kind).toBe('transparent');
    expect(setPadding(doc, -5).padding).toBe(0);
    expect(setPadding(doc, 99999).padding).toBe(1000);
    expect(setPadding(doc, 80)).toBe(doc);
    expect(setPadding(doc, Number.NaN)).toBe(doc);
    expect(setRadius(doc, -1).radius).toBe(0);
    expect(setRadius(doc, 99999).radius).toBe(2000);
    expect(setRadius(doc, 0)).toBe(doc);
    expect(setSizePreset(doc, 'story').size).toEqual({ preset: 'story', width: 1080, height: 1920 });
    expect(setSizePreset(doc, 'fit')).toBe(doc);
    expect(setSizePreset(doc, 'nope' as never)).toBe(doc);
    expect(SIZE_PRESETS.map((preset) => preset.id)).toEqual(['fit', 'square', 'story', 'link', 'banner', 'custom']);
    expect(setCustomSize(doc, 10, 99999).size).toEqual({ preset: 'custom', width: MIN_CANVAS_SIDE, height: MAX_CANVAS_SIDE });
    const custom = setCustomSize(doc, 500, 400);
    expect(setCustomSize(custom, 500, 400)).toBe(custom);
    expect(setCustomSize(custom, Number.NaN, 400)).toBe(custom);
  });
});

describe('history', () => {
  it('undo past the start and redo past the end do nothing', () => {
    const h = createHistory(0);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it('commits, undoes and redoes', () => {
    let h = createHistory(0);
    h = commit(h, 1);
    h = commit(h, 2);
    expect(h.present).toBe(2);
    h = undo(h);
    expect(h.present).toBe(1);
    expect(canRedo(h)).toBe(true);
    h = undo(h);
    expect(h.present).toBe(0);
    expect(canUndo(h)).toBe(false);
    h = redo(redo(h));
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(false);
  });

  it('a new edit after an undo drops the redo branch', () => {
    let h = commit(commit(createHistory(0), 1), 2);
    h = undo(h);
    h = commit(h, 9);
    expect(canRedo(h)).toBe(false);
    expect(h.present).toBe(9);
    expect(undo(h).present).toBe(1);
  });

  it('coalesces edits with the same key, and breakCoalescing starts a new step', () => {
    let h = createHistory('');
    for (const value of ['Y', 'YO', 'YOL', 'YOLO']) h = commit(h, value, 'text:l1');
    expect(h.past).toHaveLength(1);
    expect(undo(h).present).toBe('');
    h = breakCoalescing(h);
    h = commit(h, 'YOLO!', 'text:l1');
    expect(h.past).toHaveLength(2);
    expect(breakCoalescing(createHistory(1))).toEqual(createHistory(1));
    h = commit(h, 'other', 'text:l2');
    expect(h.past).toHaveLength(3);
  });

  it('a coalesced edit after an undo also drops the redo branch', () => {
    let h = commit(createHistory(0), 1, 'k');
    h = undo(h);
    h = commit(h, 5, 'k');
    expect(canRedo(h)).toBe(false);
  });

  it('ignores a commit of the same value and bounds the past', () => {
    const h = createHistory(1);
    expect(commit(h, 1)).toBe(h);
    let long = createHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 25; i += 1) long = commit(long, i);
    expect(long.past).toHaveLength(HISTORY_LIMIT);
    expect(long.past[0]).toBe(25);
    let tiny = createHistory(0);
    for (let i = 1; i <= 5; i += 1) tiny = commit(tiny, i, null, 2);
    expect(tiny.past).toHaveLength(2);
    expect(commit(createHistory(0), 1, null, 0).past).toHaveLength(1);
    expect(commit(createHistory(0), 1, null, Number.NaN).past).toHaveLength(1);
  });
});

describe('themes', () => {
  it('ships 8 to 10 themes with unique ids', () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(8);
    expect(THEMES.length).toBeLessThanOrEqual(10);
    expect(new Set(THEMES.map((theme) => theme.id)).size).toBe(THEMES.length);
    for (const theme of THEMES) {
      expect(isFontId(theme.layer.fontId)).toBe(true);
      expect(effectiveWeight(theme.layer.fontId, theme.layer.weight)).toBe(theme.layer.weight);
    }
  });

  it('restyles only the selected layer and the background, keeping text and position', () => {
    let doc = docWith(['one', 'two']);
    doc = updateLayer(doc, 'l1', { x: 40, size: 77, rotation: 10 });
    const themed = applyTheme(doc, 'meme', 'l1');
    const first = findLayer(themed, 'l1');
    expect(first).toMatchObject({ text: 'one', x: 40, size: 77, rotation: 10, fontId: 'anton' });
    expect(first?.outline.enabled).toBe(true);
    expect(findLayer(themed, 'l2')).toBe(findLayer(doc, 'l2'));
    expect(themed.background).toEqual({ kind: 'solid', color: '#3b3b3b' });
  });

  it('applies to every layer when nothing is selected, and to none for an unknown selection id', () => {
    const doc = docWith(['one', 'two']);
    const all = applyTheme(doc, 'neon', null);
    expect(all.layers.every((layer) => layer.fontId === 'pacifico')).toBe(true);
    const stale = applyTheme(doc, 'neon', 'gone');
    expect(stale.layers.every((layer) => layer.fontId === 'pacifico')).toBe(true);
  });

  it('an unknown theme changes nothing, an image background is kept, and an empty document is fine', () => {
    const doc = createDocument();
    expect(applyTheme(doc, 'nope', 'l1')).toBe(doc);
    const withImage = updateBackground(doc, { kind: 'image', fit: 'cover', color: '#000000' });
    expect(applyTheme(withImage, 'minimal', 'l1').background).toEqual(withImage.background);
    const empty = { ...doc, layers: [] };
    expect(applyTheme(empty, 'minimal', null).layers).toEqual([]);
  });

  it('applying a theme is one undo step', () => {
    let h = createHistory(createDocument());
    h = commit(h, applyTheme(h.present, 'retro', 'l1'));
    expect(h.past).toHaveLength(1);
    expect(undo(h).present.layers[0]?.fontId).toBe(DEFAULT_FONT_ID);
  });
});

describe('layout', () => {
  it('splits graphemes so emoji stay whole', () => {
    expect(splitGraphemes('')).toEqual([]);
    expect(splitGraphemes('ab')).toEqual(['a', 'b']);
    expect(splitGraphemes('👨‍👩‍👧x')).toHaveLength(2);
  });

  const width = (text: string) => Array.from(text).length * 10;

  it('breakLines: line breaks, empty lines, and no wrap width', () => {
    expect(breakLines('a\n\nb', null, width)).toEqual(['a', '', 'b']);
    expect(breakLines('', null, width)).toEqual(['']);
    expect(breakLines('a\r\nb', null, width)).toEqual(['a', 'b']);
    expect(breakLines('aaa bbb', 0, width)).toEqual(['aaa bbb']);
    expect(breakLines('aaa bbb', Number.NaN, width)).toEqual(['aaa bbb']);
  });

  it('breakLines wraps at spaces', () => {
    expect(breakLines('aaa bbb ccc', 70, width)).toEqual(['aaa bbb', 'ccc']);
    expect(breakLines('one\n\ntwo three', 60, width)).toEqual(['one', '', 'two', 'three']);
  });

  it('breakLines splits a word longer than the width and never cuts an emoji', () => {
    expect(breakLines('abcdefgh', 30, width)).toEqual(['abc', 'def', 'gh']);
    const lines = breakLines('😀😀😀😀😀', 25, (text) => splitGraphemes(text).length * 10);
    expect(lines).toEqual(['😀😀', '😀😀', '😀']);
    expect(breakLines('a   b', 100, width)).toEqual(['a   b']);
  });

  it('layoutLayer measures lines, height and bleed', () => {
    const layer = defaultLayer('a', { text: 'hello\nhi', size: 20, lineHeight: 1.5, outline: { enabled: true, color: '#000000', width: 6 } });
    const layout = layoutLayer(layer, stub);
    expect(layout.lines).toEqual(['hello', 'hi']);
    expect(layout.width).toBe(100);
    expect(layout.lineHeightPx).toBe(30);
    expect(layout.height).toBe(60);
    expect(layout.bleed).toBe(6);
    const wrapped = layoutLayer(defaultLayer('b', { text: 'aaaa bbbb', size: 10, boxWidth: 60 }), stub);
    expect(wrapped.width).toBe(60);
    expect(wrapped.lines).toEqual(['aaaa', 'bbbb']);
  });

  it('layoutLayer survives an empty text and a broken measure', () => {
    const empty = layoutLayer(defaultLayer('a', { text: '' }), stub);
    expect(empty.lines).toEqual(['']);
    expect(empty.width).toBe(1);
    const broken = layoutLayer(defaultLayer('a', { text: 'abc' }), () => Number.NaN);
    expect(broken.width).toBe(1);
  });

  it('layerBounds accounts for rotation and position', () => {
    const layer = defaultLayer('a', { text: 'aaaa', size: 10, lineHeight: 1, x: 100, y: -50 });
    const layout = layoutLayer(layer, stub);
    const flat = layerBounds(layer, layout);
    expect(flat).toEqual({ minX: 80, maxX: 120, minY: -55, maxY: -45 });
    const turned = layerBounds({ ...layer, rotation: 90 }, layout);
    expect(turned.maxX - turned.minX).toBeCloseTo(10);
    expect(turned.maxY - turned.minY).toBeCloseTo(40);
  });

  it('drawableLayers skips hidden and blank layers', () => {
    let doc = docWith(['a', '   ', 'c']);
    doc = setLayerVisible(doc, 'l3', false);
    expect(drawableLayers(doc).map((layer) => layer.id)).toEqual(['l1']);
  });

  it('resolveCanvasSize: presets, custom clamp, and fit to text', () => {
    const doc = createDocument();
    expect(resolveCanvasSize(setSizePreset(doc, 'square'), new Map())).toEqual({ width: 1080, height: 1080 });
    expect(resolveCanvasSize({ ...doc, size: { preset: 'custom', width: 1, height: 99999 } }, new Map())).toEqual({ width: MIN_CANVAS_SIDE, height: MAX_CANVAS_SIDE });
    const fit = { ...doc, padding: 10, layers: [defaultLayer('a', { text: 'aaaa', size: 10, lineHeight: 1, x: 100 })] };
    const size = resolveCanvasSize(fit, layoutsFor(fit));
    expect(size.width).toBe(Math.max(MIN_CANVAS_SIDE, 2 * 120 + 20));
    expect(resolveCanvasSize({ ...doc, layers: [] }, new Map())).toEqual({ width: 160, height: 160 });
    expect(resolveCanvasSize({ ...doc, padding: 0, layers: [] }, new Map())).toEqual({ width: MIN_CANVAS_SIDE, height: MIN_CANVAS_SIDE });
    const huge = { ...doc, layers: [defaultLayer('a', { text: 'a'.repeat(900), size: 1000 })] };
    expect(resolveCanvasSize(huge, layoutsFor(huge)).width).toBe(MAX_CANVAS_SIDE);
  });

  it('hitTest finds the topmost layer, honours rotation and hidden layers', () => {
    let doc = docWith(['aaaa', 'aaaa']);
    doc = updateLayer(doc, 'l1', { size: 10, lineHeight: 1, x: 0, y: 0 });
    doc = updateLayer(doc, 'l2', { size: 10, lineHeight: 1, x: 0, y: 0 });
    const layouts = layoutsFor(doc);
    expect(hitTest(doc, layouts, 0, 0)).toBe('l2');
    expect(hitTest(setLayerVisible(doc, 'l2', false), layoutsFor(setLayerVisible(doc, 'l2', false)), 0, 0)).toBe('l1');
    expect(hitTest(doc, layouts, 500, 500)).toBeNull();
    expect(hitTest(doc, layouts, Number.NaN, 0)).toBeNull();
    const turned = updateLayer(doc, 'l2', { rotation: 90 });
    expect(hitTest(turned, layoutsFor(turned), 0, 18)).toBe('l2');
    expect(hitTest({ ...doc, layers: [] }, new Map(), 0, 0)).toBeNull();
  });

  it('snapToCentre snaps within the threshold on each axis separately', () => {
    expect(snapToCentre(3, 100)).toEqual({ x: 0, y: 100, snappedX: true, snappedY: false });
    expect(snapToCentre(-8, -9)).toEqual({ x: 0, y: -9, snappedX: true, snappedY: false });
    expect(snapToCentre(50, 50)).toMatchObject({ snappedX: false, snappedY: false });
    expect(snapToCentre(5, 5, 0)).toMatchObject({ snappedX: false, snappedY: false });
    expect(snapToCentre(5, 5, Number.NaN)).toMatchObject({ snappedX: false });
    expect(snapToCentre(Number.NaN, 0).snappedX).toBe(false);
  });

  it('gradientLine follows CSS angles', () => {
    const up = gradientLine(100, 200, 0);
    expect(up.x0).toBeCloseTo(0);
    expect(up.y0).toBeCloseTo(100);
    expect(up.y1).toBeCloseTo(-100);
    const right = gradientLine(100, 200, 90);
    expect(right.x0).toBeCloseTo(-50);
    expect(right.x1).toBeCloseTo(50);
    expect(gradientLine(100, 100, Number.NaN).y1).toBeCloseTo(-50);
  });

  it('imageFitRect covers or contains, and tolerates zero sizes', () => {
    expect(imageFitRect(200, 100, 100, 100, 'cover')).toEqual({ x: -50, y: 0, width: 200, height: 100 });
    expect(imageFitRect(200, 100, 100, 100, 'contain')).toEqual({ x: 0, y: 25, width: 100, height: 50 });
    expect(imageFitRect(0, 0, 100, 50, 'cover')).toEqual({ x: 0, y: 0, width: 100, height: 50 });
    expect(imageFitRect(10, 10, 0, 0, 'contain')).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it('describeCanvas names the layers, truncates long text and counts', () => {
    const doc = docWith(['Hello', 'x'.repeat(100), 'c', 'd']);
    const text = describeCanvas(doc, { width: 300, height: 200 });
    expect(text).toContain('300 by 200');
    expect(text).toContain('4 text layers');
    expect(text).toContain('Hello');
    expect(text).toContain('...');
    expect(text).toContain('and more');
    expect(describeCanvas(docWith(['One']), { width: 1, height: 1 })).toContain('1 text layer:');
  });
});

describe('export', () => {
  it('lists PNG, JPEG and WebP only (no SVG) at 1x to 3x', () => {
    expect(EXPORT_FORMATS.map((format) => format.id)).toEqual(['png', 'jpeg', 'webp']);
    expect(EXPORT_SCALES).toEqual([1, 2, 3]);
    expect(exportFormat('webp').mime).toBe('image/webp');
    expect(exportFormat('svg').id).toBe('png');
  });

  it('planExport accepts sizes at the caps and rejects just past them', () => {
    expect(planExport(100, 100, 3)).toMatchObject({ ok: true, width: 300, height: 300, message: null, maxScale: 3 });
    expect(planExport(MAX_EXPORT_SIDE, 100, 1).ok).toBe(true);
    const wide = planExport(MAX_EXPORT_SIDE + 1, 100, 1);
    expect(wide.ok).toBe(false);
    expect(wide.maxScale).toBeNull();
    expect(wide.message).toContain('Make the canvas smaller');
    const side = planExport(4096, 100, 2);
    expect(side.ok).toBe(true);
    const over = planExport(4097, 100, 2);
    expect(over.ok).toBe(false);
    expect(over.maxScale).toBe(1);
    expect(over.message).toContain('Try 1× or lower');
    expect(planExport(5656, 5656, 1).ok).toBe(true);
    expect(5656 * 5656).toBeLessThanOrEqual(MAX_EXPORT_PIXELS);
    expect(planExport(5657, 5657, 1).ok).toBe(false);
    expect(planExport(3000, 3000, 2).message).toContain('MP');
    expect(planExport(2000, 2000, 3).maxScale).toBe(2);
  });

  it('planExport tolerates malformed input', () => {
    expect(planExport(Number.NaN, Number.NaN, Number.NaN)).toMatchObject({ ok: true, width: 1, height: 1 });
    expect(planExport(100, 100, 99).width).toBe(300);
    expect(planExport(100, 100, -4).width).toBe(100);
  });

  it('exportFileName uses the first line, safe characters and the right extension', () => {
    expect(exportFileName(docWith(['Hello, World!\nsecond']), 'png')).toBe('hello-world.png');
    expect(exportFileName(docWith(['Café Ünïcode']), 'jpg')).toBe('cafe-unicode.jpg');
    expect(exportFileName(docWith(['\n\nreal line']), 'webp')).toBe('real-line.webp');
    expect(exportFileName(docWith(['a'.repeat(100)]), 'png')).toBe(`${'a'.repeat(40)}.png`);
    expect(exportFileName(docWith(['../../etc/passwd']), 'png')).toBe('etc-passwd.png');
  });

  it('exportFileName falls back for symbols, emoji, empty and hidden text', () => {
    expect(exportFileName(docWith(['!!!???']), 'png')).toBe(`${FALLBACK_FILE_NAME}.png`);
    expect(exportFileName(docWith(['😀🎉']), 'png')).toBe(`${FALLBACK_FILE_NAME}.png`);
    expect(exportFileName(docWith(['']), 'png')).toBe(`${FALLBACK_FILE_NAME}.png`);
    expect(exportFileName({ ...createDocument(), layers: [] }, 'png')).toBe(`${FALLBACK_FILE_NAME}.png`);
    expect(exportFileName(docWith(['ok']), '../x')).toBe('ok.png');
    expect(exportFileName(setLayerVisible(docWith(['ok']), 'l1', false), 'png')).toBe(`${FALLBACK_FILE_NAME}.png`);
  });
});

describe('background image checks', () => {
  const png = (width: number, height: number) => {
    const bytes = new Uint8Array(32);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(bytes.buffer).setUint32(16, width);
    new DataView(bytes.buffer).setUint32(20, height);
    return bytes;
  };

  it('reads PNG, GIF, BMP, WebP and JPEG sizes from headers', () => {
    expect(sniffImageSize(png(640, 480))).toEqual({ width: 640, height: 480 });
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x20, 0x01, 0x10, 0x00, 0, 0]);
    expect(sniffImageSize(gif)).toEqual({ width: 288, height: 16 });
    const bmp = new Uint8Array(30);
    bmp.set([0x42, 0x4d], 0);
    new DataView(bmp.buffer).setInt32(18, 300, true);
    new DataView(bmp.buffer).setInt32(22, -200, true);
    expect(sniffImageSize(bmp)).toEqual({ width: 300, height: 200 });
    const webpX = new Uint8Array(32);
    webpX.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 0);
    webpX.set([99, 0, 0], 24);
    webpX.set([49, 0, 0], 27);
    expect(sniffImageSize(webpX)).toEqual({ width: 100, height: 50 });
    const webpL = new Uint8Array(32);
    webpL.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c], 0);
    const bits = 199 | (99 << 14);
    webpL.set([bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255], 21);
    expect(sniffImageSize(webpL)).toEqual({ width: 200, height: 100 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0, 0, 0]);
    expect(sniffImageSize(jpeg)).toEqual({ width: 640, height: 480 });
  });

  it('returns null for unknown, truncated and empty data', () => {
    expect(sniffImageSize(new Uint8Array())).toBeNull();
    expect(sniffImageSize(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeNull();
    expect(sniffImageSize(png(1, 1).subarray(0, 10))).toBeNull();
    expect(sniffImageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    const webpOther = new Uint8Array(32);
    webpOther.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x41, 0x4c, 0x50, 0x48], 0);
    expect(sniffImageSize(webpOther)).toBeNull();
  });

  it('backgroundImageProblem checks type, bytes and pixels at both ends of each cap', () => {
    const ok = { name: 'a.png', type: 'image/png', size: 1000 };
    expect(backgroundImageProblem(ok, { width: 100, height: 100 })).toBeNull();
    expect(backgroundImageProblem({ ...ok, type: 'image/svg+xml' }, { width: 1, height: 1 })).toContain('not a PNG');
    expect(backgroundImageProblem({ ...ok, type: '' }, { width: 1, height: 1 })).toContain('not a PNG');
    expect(backgroundImageProblem({ ...ok, size: MAX_BG_IMAGE_BYTES }, { width: 1, height: 1 })).toBeNull();
    expect(backgroundImageProblem({ ...ok, size: MAX_BG_IMAGE_BYTES + 1 }, { width: 1, height: 1 })).toContain('MB');
    expect(backgroundImageProblem({ ...ok, size: 0 }, { width: 1, height: 1 })).toContain('empty');
    expect(backgroundImageProblem(ok, null)).toContain('could not be read');
    expect(backgroundImageProblem(ok, { width: 0, height: 10 })).toContain('could not be read');
    expect(backgroundImageProblem(ok, { width: 5000, height: MAX_BG_IMAGE_PIXELS / 5000 })).toBeNull();
    expect(backgroundImageProblem(ok, { width: 5000, height: MAX_BG_IMAGE_PIXELS / 5000 + 1 })).toContain('MP');
    expect(BG_IMAGE_TYPES).toContain('image/webp');
  });
});
