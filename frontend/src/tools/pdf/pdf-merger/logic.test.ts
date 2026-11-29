import { describe, expect, it } from 'vitest';
import {
  hasPdfMagicBytes,
  inspectPdfBytes,
  mergePdfDocuments,
  normalizePdfFileName,
  reorderItems,
} from './logic';

async function createSamplePdf(pageSizes: readonly [number, number][]): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (const [w, h] of pageSizes) {
    doc.addPage([w, h]);
  }
  return new Uint8Array(await doc.save());
}

describe('pdf-merger logic', () => {
  it('validates %PDF- magic bytes accurately', () => {
    expect(hasPdfMagicBytes(new Uint8Array())).toBe(false);
    expect(hasPdfMagicBytes(new TextEncoder().encode('PNG'))).toBe(false);
    expect(hasPdfMagicBytes(new TextEncoder().encode('%PDF-1.7\n'))).toBe(true);
    expect(hasPdfMagicBytes(new TextEncoder().encode('   %PDF-1.4\n'))).toBe(true);
  });

  it('inspects valid PDFs and rejects empty, non-PDF, or corrupted bytes cleanly', async () => {
    const valid = await createSamplePdf([
      [400, 600],
      [500, 700],
    ]);
    expect(await inspectPdfBytes(valid, 'a.pdf')).toEqual({ pageCount: 2, error: null });

    const empty = await inspectPdfBytes(new Uint8Array(), 'empty.pdf');
    expect(empty.error).toMatch(/empty/i);

    const nonPdf = await inspectPdfBytes(new TextEncoder().encode('hello world'), 'note.txt');
    expect(nonPdf.error).toMatch(/Missing "%PDF-"/);

    const corrupted = await inspectPdfBytes(
      new TextEncoder().encode('%PDF-1.7\ngarbage-not-a-valid-xref'),
      'bad.pdf',
    );
    expect(corrupted.error).toMatch(/corrupted|Unable to parse/i);
  });

  it('reorders items and normalizes output PDF filenames', () => {
    expect(reorderItems(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(reorderItems(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(reorderItems(['a', 'b'], -1, 1)).toEqual(['a', 'b']);

    expect(normalizePdfFileName('report-q4')).toBe('report-q4.pdf');
    expect(normalizePdfFileName('  combined.PDF  ')).toBe('combined.PDF');
    expect(normalizePdfFileName('   ')).toBe('merged.pdf');
  });

  it('merges multiple PDFs preserving exact page order and dimensions', async () => {
    expect(await mergePdfDocuments([])).toEqual({
      pdfBytes: null,
      totalPages: 0,
      error: null,
    });

    const pdfA = await createSamplePdf([
      [300, 400],
      [310, 410],
    ]);
    const singleErr = await mergePdfDocuments([{ name: 'only.pdf', bytes: pdfA }]);
    expect(singleErr.error).toMatch(/at least 2 PDF files/i);

    const pdfB = await createSamplePdf([
      [500, 600],
      [510, 610],
      [520, 620],
    ]);

    const merged = await mergePdfDocuments([
      { name: 'b.pdf', bytes: pdfB },
      { name: 'a.pdf', bytes: pdfA },
    ]);
    expect(merged.error).toBeNull();
    expect(merged.totalPages).toBe(5);
    if (!merged.pdfBytes) throw new Error('Expected merged pdfBytes');

    const { PDFDocument } = await import('pdf-lib');
    const verified = await PDFDocument.load(merged.pdfBytes);
    expect(verified.getPageCount()).toBe(5);
    expect(verified.getPage(0).getSize()).toEqual({ width: 500, height: 600 });
    expect(verified.getPage(3).getSize()).toEqual({ width: 300, height: 400 });
    expect(verified.getPage(4).getSize()).toEqual({ width: 310, height: 410 });
  });
});
