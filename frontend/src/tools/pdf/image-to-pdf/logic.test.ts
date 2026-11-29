import { describe, expect, it } from 'vitest';
import {
  buildPdfFromImages,
  computeImagePlacement,
  detectImageFormat,
  reorderImages,
} from './logic';

// Minimal valid 1x1 red RGB PNG
const VALID_1X1_PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

// Minimal valid 1x1 JPEG
const VALID_1X1_JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  ),
  (c) => c.charCodeAt(0),
);

describe('image-to-pdf logic', () => {
  it('detects PNG and JPEG magic bytes and rejects unsupported files', () => {
    expect(detectImageFormat(VALID_1X1_PNG)).toBe('png');
    expect(detectImageFormat(VALID_1X1_JPEG)).toBe('jpeg');
    expect(detectImageFormat(new TextEncoder().encode('GIF89a'))).toBeNull();
    expect(detectImageFormat(new Uint8Array())).toBeNull();
  });

  it('computes A4, Letter, and Fit-to-Image layouts with margins and orientation', () => {
    const a4Portrait = computeImagePlacement(1000, 500, {
      pageSize: 'a4',
      orientation: 'portrait',
      margin: 'medium', // 36pt
    });
    expect(a4Portrait.pageWidth).toBeCloseTo(595.28, 2);
    expect(a4Portrait.pageHeight).toBeCloseTo(841.89, 2);
    expect(a4Portrait.drawWidth).toBeCloseTo(595.28 - 72, 2);
    expect(a4Portrait.drawX).toBeCloseTo(36, 2);

    const letterLandscape = computeImagePlacement(400, 200, {
      pageSize: 'letter',
      orientation: 'landscape',
      margin: 'none',
    });
    expect(letterLandscape.pageWidth).toBe(792);
    expect(letterLandscape.pageHeight).toBe(612);

    const fitMargin = computeImagePlacement(320, 240, {
      pageSize: 'fit',
      orientation: 'portrait',
      margin: 'small', // 18pt
    });
    expect(fitMargin.pageWidth).toBe(356);
    expect(fitMargin.pageHeight).toBe(276);
  });

  it('reorders items and builds a multi-page PDF from PNG and JPEG bytes', async () => {
    expect(reorderImages([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(await buildPdfFromImages([])).toEqual({
      pdfBytes: null,
      pageCount: 0,
      error: null,
    });

    const bad = await buildPdfFromImages([
      { name: 'fake.png', bytes: new TextEncoder().encode('not-an-image') },
    ]);
    expect(bad.error).toMatch(/Unsupported or invalid image header/);

    const built = await buildPdfFromImages(
      [
        { name: 'one.png', bytes: VALID_1X1_PNG },
        { name: 'two.jpg', bytes: VALID_1X1_JPEG },
      ],
      { pageSize: 'letter', orientation: 'landscape', margin: 'small' },
    );
    expect(built.error).toBeNull();
    expect(built.pageCount).toBe(2);
    if (!built.pdfBytes) throw new Error('Expected built PDF bytes');

    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(built.pdfBytes);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
  });
});
