import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WATERMARK_NUMBERS_OPTIONS,
  applyWatermarkAndPageNumbers,
  findUnsupportedWinAnsiChars,
  formatPageNumberLabel,
  parseHexColorToRgb,
  validateWinAnsiText,
} from './logic';

async function createSamplePdf(pages: number): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    doc.addPage([595, 842]);
  }
  return new Uint8Array(await doc.save());
}

describe('pdf-watermark-numbers logic', () => {
  it('accepts WinAnsi characters and flags unsupported emoji or CJK characters clearly', () => {
    expect(findUnsupportedWinAnsiChars('CONFIDENTIAL © 2026 — €100 Café')).toEqual([]);
    expect(validateWinAnsiText('DRAFT — Internal Use Only')).toBeNull();

    expect(findUnsupportedWinAnsiChars('SECRET 🔒 機密')).toEqual(['🔒', '機', '密']);
    expect(validateWinAnsiText('TOP SECRET 🔒')).toMatch(/WinAnsi.*"🔒"/);
  });

  it('parses hex colors and formats page number labels with custom start-at offsets', () => {
    expect(parseHexColorToRgb('#ff0080')).toEqual({ r: 1, g: 0, b: 128 / 255 });
    expect(parseHexColorToRgb('xyz')).toBeNull();

    expect(formatPageNumberLabel(0, 5, 'page-of-total', 1)).toBe('Page 1 of 5');
    expect(formatPageNumberLabel(2, 5, 'slash', 10)).toBe('12 / 14');
  });

  it('stamps diagonal watermarks and page numbers onto all pages and rejects invalid inputs', async () => {
    const pdf = await createSamplePdf(3);

    const unicodeErr = await applyWatermarkAndPageNumbers(pdf, {
      ...DEFAULT_WATERMARK_NUMBERS_OPTIONS,
      watermarkText: 'CONFIDENTIAL 🔒',
    });
    expect(unicodeErr.error).toMatch(/WinAnsi/);

    const disabledBoth = await applyWatermarkAndPageNumbers(pdf, {
      ...DEFAULT_WATERMARK_NUMBERS_OPTIONS,
      enableWatermark: false,
      enablePageNumbers: false,
    });
    expect(disabledBoth.error).toMatch(/Enable a non-empty watermark or page numbers/i);

    const stamped = await applyWatermarkAndPageNumbers(pdf, {
      ...DEFAULT_WATERMARK_NUMBERS_OPTIONS,
      watermarkText: 'INTERNAL DRAFT — €',
      pageNumberPosition: 'bottom-right',
      pageNumberFormat: 'slash',
      startAtNumber: 5,
    });
    expect(stamped.error).toBeNull();
    expect(stamped.pageCount).toBe(3);
    if (!stamped.pdfBytes) throw new Error('Expected stamped pdfBytes');

    const { PDFDocument } = await import('pdf-lib');
    const out = await PDFDocument.load(stamped.pdfBytes);
    expect(out.getPageCount()).toBe(3);
  });
});
