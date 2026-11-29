import { describe, expect, it } from 'vitest';
import {
  calculateInvoiceTotals,
  createDefaultInvoiceDraft,
  formatMoney,
  generateInvoicePdf,
  roundMoney,
} from './logic';

describe('invoice-pdf-generator logic', () => {
  it('rounds currency safely and formats multi-currency amounts with ASCII separators', () => {
    expect(roundMoney(0.1 + 0.2, 2)).toBe(0.3);
    expect(roundMoney(1.005, 2)).toBe(1.01);
    expect(formatMoney(1234.5, 'USD')).toBe('$1,234.50');
    expect(formatMoney(150000, 'JPY')).toBe('¥150,000');
    expect(formatMoney(2500000, 'IDR')).toBe('Rp 2,500,000');
  });

  it('computes subtotal, percentage/fixed discounts, and tax accurately with deterministic dates', () => {
    const base = createDefaultInvoiceDraft(new Date('2026-04-01T00:00:00.000Z'));
    expect(base.issueDate).toBe('2026-04-01');
    expect(base.dueDate).toBe('2026-04-15');

    const calc = calculateInvoiceTotals({
      ...base,
      items: [
        { id: '1', description: 'Service A', quantity: 3, unitPrice: 19.99 }, // 59.97
        { id: '2', description: 'Service B', quantity: 2, unitPrice: 20.015 }, // 40.03
      ],
      discountMode: 'percent',
      discountValue: 10, // 10.00
      taxPercent: 8.5, // 90.00 * 0.085 = 7.65
    });

    expect(calc.error).toBeNull();
    expect(calc.subtotal).toBe(100);
    expect(calc.discountAmount).toBe(10);
    expect(calc.taxableAmount).toBe(90);
    expect(calc.taxAmount).toBe(7.65);
    expect(calc.grandTotal).toBe(97.65);

    const badEmoji = calculateInvoiceTotals({
      ...base,
      clientName: 'Northwind 🚀',
    });
    expect(badEmoji.error).toMatch(/WinAnsi.*"🚀"/);
  });

  it('generates valid single-page and multi-page invoice PDFs end-to-end', async () => {
    const draft = createDefaultInvoiceDraft(new Date('2026-04-01T00:00:00.000Z'));
    const single = await generateInvoicePdf(draft);
    expect(single.error).toBeNull();
    expect(single.pageCount).toBe(1);
    if (!single.pdfBytes) throw new Error('Expected invoice pdfBytes');

    const { PDFDocument } = await import('pdf-lib');
    const parsedSingle = await PDFDocument.load(single.pdfBytes);
    expect(parsedSingle.getPageCount()).toBe(1);
    expect(parsedSingle.getTitle()).toBe('INVOICE INV-1001');

    // 40 line items should paginate cleanly onto 2+ pages
    const manyItems = Array.from({ length: 40 }, (_, i) => ({
      id: `row-${i + 1}`,
      description: `Consulting milestone deliverable #${i + 1}`,
      quantity: 1,
      unitPrice: 125,
    }));
    const multi = await generateInvoicePdf({ ...draft, items: manyItems });
    expect(multi.error).toBeNull();
    expect(multi.pageCount).toBeGreaterThanOrEqual(2);
  });
});
