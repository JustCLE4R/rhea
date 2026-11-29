import { describe, expect, it } from 'vitest';
import {
  buildPageChunks,
  extractPdfPages,
  formatPagesAsRangeExpression,
  inspectPdfPageCount,
  parsePageRangeExpression,
  splitPdfToZip,
  togglePageInSelection,
} from './logic';

async function createNumberedSizedPdf(count: number): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 1; i <= count; i++) {
    doc.addPage([200 + i * 10, 400]);
  }
  return new Uint8Array(await doc.save());
}

describe('pdf-splitter logic', () => {
  it('returns empty pages and null error for empty or whitespace range input', () => {
    expect(parsePageRangeExpression('', 10)).toEqual({ pages: [], error: null });
    expect(parsePageRangeExpression('   ', 10)).toEqual({ pages: [], error: null });
  });

  it('parses valid page ranges and deduplicates overlapping selections when enabled', () => {
    expect(parsePageRangeExpression('1-3, 5, 8-10', 10)).toEqual({
      pages: [1, 2, 3, 5, 8, 9, 10],
      error: null,
    });

    expect(parsePageRangeExpression('1-3, 2, 3-4', 10, { deduplicate: true })).toEqual({
      pages: [1, 2, 3, 4],
      error: null,
    });

    expect(parsePageRangeExpression('1-2, 2', 10, { deduplicate: false })).toEqual({
      pages: [1, 2, 2],
      error: null,
    });
  });

  it.each([
    ['0', 10, /start at 1/i],
    ['0-3', 10, /start at 1/i],
    ['6-2', 10, /Reversed range "6-2"/i],
    ['11', 10, /exceeds the document's 10 pages/i],
    ['8-12', 10, /exceeds the document's 10 pages/i],
    ['1,,3', 10, /Empty segment/i],
    ['1-2-3', 10, /Invalid page token/i],
    ['abc', 10, /Invalid page token/i],
    ['-4', 10, /Invalid page token/i],
  ])('rejects invalid page expression %s with actionable error', (expr, maxPages, pattern) => {
    const parsed = parsePageRangeExpression(expr, maxPages);
    expect(parsed.pages).toEqual([]);
    expect(parsed.error).toMatch(pattern);
  });

  it('builds fixed N-page chunks cleanly', () => {
    const res = buildPageChunks(5, 2);
    expect(res.error).toBeNull();
    expect(res.chunks).toEqual([
      { startPage: 1, endPage: 2, pages: [1, 2] },
      { startPage: 3, endPage: 4, pages: [3, 4] },
      { startPage: 5, endPage: 5, pages: [5] },
    ]);
    expect(buildPageChunks(5, 0).error).toMatch(/at least 1 page/i);
  });

  it('formats page selections into compact range strings and toggles pages interactively', () => {
    expect(formatPagesAsRangeExpression([])).toBe('');
    expect(formatPagesAsRangeExpression([5, 1, 2, 3, 9, 8])).toBe('1-3, 5, 8-9');
    expect(togglePageInSelection([1, 2, 3], 2, 6)).toBe('1, 3');
    expect(togglePageInSelection([1, 3], 2, 6)).toBe('1-3');
  });

  it('extracts requested pages into a single PDF and splits chunks into a valid ZIP archive', async () => {
    const pdf = await createNumberedSizedPdf(5);
    expect(await inspectPdfPageCount(pdf)).toEqual({ pageCount: 5, error: null });

    const extracted = await extractPdfPages(pdf, [5, 2]);
    expect(extracted.error).toBeNull();
    expect(extracted.pageCount).toBe(2);
    if (!extracted.pdfBytes) throw new Error('Expected extracted pdfBytes');

    const { PDFDocument } = await import('pdf-lib');
    const outDoc = await PDFDocument.load(extracted.pdfBytes);
    expect(outDoc.getPageCount()).toBe(2);
    expect(outDoc.getPage(0).getSize().width).toBe(250); // page 5
    expect(outDoc.getPage(1).getSize().width).toBe(220); // page 2

    const zipped = await splitPdfToZip(pdf, 'handbook.pdf', 2);
    expect(zipped.error).toBeNull();
    expect(zipped.partCount).toBe(3);
    if (!zipped.zipBytes) throw new Error('Expected zipped bytes');

    const { default: JSZip } = await import('jszip');
    const archive = await JSZip.loadAsync(zipped.zipBytes);
    const names = Object.keys(archive.files).sort();
    expect(names).toEqual([
      'handbook-pages-01-02.pdf',
      'handbook-pages-03-04.pdf',
      'handbook-pages-05.pdf',
    ]);
  });
});
