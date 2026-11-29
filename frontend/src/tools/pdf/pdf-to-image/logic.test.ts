import { describe, expect, it } from 'vitest';
import {
  formatPagesAsRangeExpression,
  formatRenderedImageFilename,
  hasPdfMagicBytes,
  inspectPdfPageCount,
  packImagesToZip,
  parsePageRangeExpression,
  togglePageInSelection,
} from './logic';

async function createSamplePdf(pages: number): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    doc.addPage([300, 400]);
  }
  return new Uint8Array(await doc.save());
}

describe('pdf-to-image logic', () => {
  it('checks %PDF- magic bytes and inspects page counts safely', async () => {
    expect(hasPdfMagicBytes(new Uint8Array())).toBe(false);
    expect(hasPdfMagicBytes(new TextEncoder().encode('%PDF-1.7'))).toBe(true);

    const pdf = await createSamplePdf(4);
    expect(await inspectPdfPageCount(pdf)).toEqual({ pageCount: 4, error: null });

    const invalid = await inspectPdfPageCount(new TextEncoder().encode('not-a-pdf'));
    expect(invalid.error).toMatch(/Missing "%PDF-"/);
  });

  it('validates custom page ranges and rejects reversed, out-of-bounds, and malformed tokens', () => {
    expect(parsePageRangeExpression('', 6)).toEqual({ pages: [], error: null });
    expect(parsePageRangeExpression('1-3, 2, 6', 6)).toEqual({
      pages: [1, 2, 3, 6],
      error: null,
    });
    expect(parsePageRangeExpression('4-2', 6).error).toMatch(/Reversed range/i);
    expect(parsePageRangeExpression('1-9', 6).error).toMatch(/exceeds/i);
    expect(parsePageRangeExpression('0', 6).error).toMatch(/start at 1/i);
    expect(parsePageRangeExpression('foo', 6).error).toMatch(/Invalid page token/i);

    expect(formatPagesAsRangeExpression([4, 1, 2, 3])).toBe('1-4');
    expect(togglePageInSelection([1, 2, 3], 2, 6)).toBe('1, 3');
  });

  it('formats zero-padded output image filenames and packages rendered images into a ZIP', async () => {
    expect(formatRenderedImageFilename('slides.pdf', 3, 12, 'png')).toBe('slides-page-03.png');
    expect(formatRenderedImageFilename('deck.PDF', 7, 120, 'jpeg')).toBe('deck-page-007.jpg');

    const emptyZip = await packImagesToZip([]);
    expect(emptyZip.error).toMatch(/No rendered images/i);

    const zipRes = await packImagesToZip([
      { fileName: 'deck-page-01.png', bytes: new Uint8Array([1, 2, 3]) },
      { fileName: 'deck-page-02.png', bytes: new Uint8Array([4, 5, 6]) },
    ]);
    expect(zipRes.error).toBeNull();
    if (!zipRes.zipBytes) throw new Error('Expected zipBytes');

    const { default: JSZip } = await import('jszip');
    const loaded = await JSZip.loadAsync(zipRes.zipBytes);
    expect(Object.keys(loaded.files).sort()).toEqual(['deck-page-01.png', 'deck-page-02.png']);
  });
});
