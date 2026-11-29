import { describe, expect, it } from 'vitest';
import {
  exportOrganizedPdf,
  inspectPdfPages,
  movePageItem,
  normalizeRotation,
  rotateAllActivePages,
  rotatePageItem,
  toggleDeletePageItem,
} from './logic';

async function createSamplePdf(): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage([300, 500]);
  doc.addPage([400, 500]);
  doc.addPage([500, 500]);
  return new Uint8Array(await doc.save());
}

describe('pdf-page-organizer logic', () => {
  it('normalizes rotation angles into canonical 90-degree steps', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(360)).toBe(0);
  });

  it('prevents deleting all pages and allows restoring deleted pages', async () => {
    const pdf = await createSamplePdf();
    const { pages, error } = await inspectPdfPages(pdf);
    expect(error).toBeNull();
    expect(pages).toHaveLength(3);

    const step1 = toggleDeletePageItem(pages, 'page-1');
    expect(step1.error).toBeNull();
    const step2 = toggleDeletePageItem(step1.pages, 'page-2');
    expect(step2.error).toBeNull();

    // Deleting the last remaining page must be blocked
    const blocked = toggleDeletePageItem(step2.pages, 'page-3');
    expect(blocked.error).toMatch(/Cannot delete every page/i);
    expect(blocked.pages.filter((p) => !p.deleted)).toHaveLength(1);

    // Restoring a deleted page succeeds
    const restored = toggleDeletePageItem(blocked.pages, 'page-1');
    expect(restored.error).toBeNull();
    expect(restored.pages.filter((p) => !p.deleted)).toHaveLength(2);
  });

  it('rotates, reorders, omits deleted pages, and exports a valid modified PDF', async () => {
    const pdf = await createSamplePdf();
    const inspected = await inspectPdfPages(pdf);
    let pages = inspected.pages;

    // Delete page 2, move page 3 before page 1, rotate page 1 by 90° and all active by +180°
    pages = toggleDeletePageItem(pages, 'page-2').pages;
    pages = movePageItem(pages, 2, 0);
    pages = rotatePageItem(pages, 'page-1', 90);
    pages = rotateAllActivePages(pages, 180);

    const exported = await exportOrganizedPdf(pdf, pages);
    expect(exported.error).toBeNull();
    expect(exported.exportedPageCount).toBe(2);
    if (!exported.pdfBytes) throw new Error('Expected exported pdfBytes');

    const { PDFDocument } = await import('pdf-lib');
    const verified = await PDFDocument.load(exported.pdfBytes);
    expect(verified.getPageCount()).toBe(2);

    // First exported page was original page 3 (width 500, rotated 180°)
    expect(verified.getPage(0).getSize().width).toBe(500);
    expect(verified.getPage(0).getRotation().angle).toBe(180);

    // Second exported page was original page 1 (width 300, rotated 90 + 180 = 270°)
    expect(verified.getPage(1).getSize().width).toBe(300);
    expect(verified.getPage(1).getRotation().angle).toBe(270);
  });
});
