import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { applySignature, computePlacement, parsePageSelection, removeLightBackground, signedFileName, toWinAnsiSafe, trimBounds } from './logic';

// 2×1 PNG (one opaque black pixel, one transparent pixel).
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGNgYGD4z8DAwMAAAAQAAWVNWCAAAAAASUVORK5CYII='), (c) => c.charCodeAt(0));

async function makePdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([600, 800]);
  return doc.save();
}

describe('parsePageSelection', () => {
  it.each([
    ['all', 3, [1, 2, 3]],
    ['1', 3, [1]],
    ['3,1', 3, [1, 3]],
    ['1-2, last', 5, [1, 2, 5]],
    ['2-last', 4, [2, 3, 4]],
    [' 2 , 2 ', 3, [2]],
  ])('%s of %d pages → %j', (input, count, pages) => {
    expect(parsePageSelection(input, count)).toEqual({ pages, error: null });
  });

  it.each([
    ['', 3, 'Enter page numbers'],
    ['4', 3, 'does not exist'],
    ['3-1', 3, 'outside pages'],
    ['0-2', 3, 'outside pages'],
    ['abc', 3, 'is not a page number'],
    ['1', 0, 'no pages'],
  ])('rejects %s', (input, count, error) => {
    expect(parsePageSelection(input, count).error).toContain(error);
  });
});

describe('computePlacement', () => {
  it('converts top-left fractions to a bottom-left PDF rectangle', () => {
    expect(computePlacement({ pageWidthPt: 600, pageHeightPt: 800, imageWidthPx: 400, imageHeightPx: 100, xFraction: 0.5, yFraction: 0.75, widthFraction: 0.25 })).toEqual({ x: 300, y: 162.5, width: 150, height: 37.5 });
  });

  it('keeps the signature on the page', () => {
    const rect = computePlacement({ pageWidthPt: 600, pageHeightPt: 800, imageWidthPx: 200, imageHeightPx: 100, xFraction: 0.95, yFraction: 1.2, widthFraction: 0.5 });
    expect(rect.x + rect.width).toBeLessThanOrEqual(600);
    expect(rect.y).toBeGreaterThanOrEqual(0);
  });

  it('caps tall images to the page height and defaults the aspect for empty images', () => {
    const tall = computePlacement({ pageWidthPt: 600, pageHeightPt: 800, imageWidthPx: 10, imageHeightPx: 1000, xFraction: 0, yFraction: 0, widthFraction: 1 });
    expect(tall.height).toBe(800);
    expect(computePlacement({ pageWidthPt: 100, pageHeightPt: 100, imageWidthPx: 0, imageHeightPx: 0, xFraction: 0, yFraction: 0, widthFraction: 0.5 }).height).toBe(20);
  });
});

describe('image helpers', () => {
  it('finds the bounding box of visible pixels', () => {
    const w = 4;
    const h = 3;
    const rgba = new Uint8ClampedArray(w * h * 4);
    rgba[(1 * w + 2) * 4 + 3] = 255; // (2,1)
    rgba[(2 * w + 1) * 4 + 3] = 255; // (1,2)
    expect(trimBounds(rgba, w, h)).toEqual({ x: 1, y: 1, width: 2, height: 2 });
    expect(trimBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull();
  });

  it('removes near-white backgrounds but keeps ink', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 10, 10, 30, 255, 200, 200, 200, 255]);
    const out = removeLightBackground(rgba);
    expect(out[3]).toBe(0); // white → transparent
    expect(out[7]).toBe(255); // ink stays opaque
    expect(out[11]).toBeGreaterThan(0); // light grey → partially transparent
    expect(out[11]).toBeLessThan(255);
    expect(rgba[3]).toBe(255); // input untouched
  });

  it('makes captions WinAnsi-safe', () => {
    expect(toWinAnsiSafe('Signed: 2026-12-02 — Ada')).toBe('Signed: 2026-12-02 ? Ada');
    expect(toWinAnsiSafe('Café')).toBe('Café');
    expect(toWinAnsiSafe('x'.repeat(200))).toHaveLength(120);
  });

  it('names the output', () => {
    expect(signedFileName('Contract.pdf')).toBe('Contract-signed.pdf');
  });
});

describe('applySignature', () => {
  it('stamps the signature (and caption) on the selected pages only', async () => {
    const pdf = await makePdf(3);
    const result = await applySignature(pdf, PNG, { pages: [1, 3], xFraction: 0.6, yFraction: 0.8, widthFraction: 0.25, caption: 'Signed 2026-12-02' });
    expect(result.error).toBeNull();
    if (!result.bytes) throw new Error('no bytes');
    const out = await PDFDocument.load(result.bytes);
    expect(out.getPageCount()).toBe(3);
    const hasXObject = (index: number) => {
      const resources = out.getPage(index).node.Resources();
      return resources?.toString().includes('/XObject') ?? false;
    };
    expect([hasXObject(0), hasXObject(1), hasXObject(2)]).toEqual([true, false, true]);
  });

  it('reports unreadable PDFs and images', async () => {
    expect((await applySignature(new TextEncoder().encode('nope'), PNG, { pages: [1], xFraction: 0, yFraction: 0, widthFraction: 0.2, caption: null })).error).toContain('could not be read');
    expect((await applySignature(await makePdf(1), new Uint8Array([1, 2, 3]), { pages: [1], xFraction: 0, yFraction: 0, widthFraction: 0.2, caption: null })).error).toContain('could not be embedded');
  });
});
