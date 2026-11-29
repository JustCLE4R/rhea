/**
 * Pure invoice calculation, safe currency rounding, WinAnsi text sanitization,
 * and clean multi-page A4 PDF invoice builder (`pdf-lib` dynamically imported).
 */

export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' | 'SGD' | 'JPY' | 'IDR';
export type DiscountMode = 'percent' | 'fixed';
export type DocumentHeading = 'INVOICE' | 'RECEIPT';

export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface InvoiceDraft {
  documentHeading: DocumentHeading;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  currency: CurrencyCode;
  senderName: string;
  senderDetails: string;
  clientName: string;
  clientDetails: string;
  items: InvoiceLineItem[];
  discountMode: DiscountMode;
  discountValue: number;
  taxPercent: number;
  notes: string;
}

export interface ComputedLineItem extends InvoiceLineItem {
  lineTotal: number;
}

export interface InvoiceTotals {
  decimals: number;
  computedItems: ComputedLineItem[];
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  grandTotal: number;
  error: string | null;
}

interface CurrencySpec {
  symbol: string;
  decimals: number;
}

export const CURRENCY_SPECS: Readonly<Record<CurrencyCode, CurrencySpec>> = {
  USD: { symbol: '$', decimals: 2 },
  EUR: { symbol: '€', decimals: 2 },
  GBP: { symbol: '£', decimals: 2 },
  CAD: { symbol: 'CA$', decimals: 2 },
  AUD: { symbol: 'A$', decimals: 2 },
  SGD: { symbol: 'S$', decimals: 2 },
  JPY: { symbol: '¥', decimals: 0 },
  IDR: { symbol: 'Rp ', decimals: 0 },
};

const WIN_ANSI_EXTRA = new Set<number>([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x017e, 0x0178,
]);

export function findUnsupportedWinAnsi(text: string): string[] {
  const unsupported = new Set<string>();
  for (const ch of text) {
    if (ch === '\n' || ch === '\r' || ch === '\t') continue;
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    const ok = (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WIN_ANSI_EXTRA.has(cp);
    if (!ok) unsupported.add(ch);
  }
  return [...unsupported];
}

export function roundMoney(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Formats currency using pure ASCII thousands/decimal separators so `pdf-lib`
 * WinAnsi fonts never encounter narrow no-break spaces (`\u202F`).
 */
export function formatMoney(amount: number, currency: CurrencyCode): string {
  const spec = CURRENCY_SPECS[currency];
  const rounded = roundMoney(amount, spec.decimals);
  const negative = rounded < 0;
  const absFixed = Math.abs(rounded).toFixed(spec.decimals);
  const [intPartRaw, fracPart] = absFixed.split('.');
  const intPart = (intPartRaw ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const numStr = fracPart !== undefined ? `${intPart}.${fracPart}` : intPart;
  return `${negative ? '-' : ''}${spec.symbol}${numStr}`;
}

function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createDefaultInvoiceDraft(now: Date = new Date()): InvoiceDraft {
  const issue = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const due = new Date(issue.getTime() + 14 * 24 * 60 * 60 * 1000);

  return {
    documentHeading: 'INVOICE',
    invoiceNumber: 'INV-1001',
    issueDate: formatIsoDate(issue),
    dueDate: formatIsoDate(due),
    currency: 'USD',
    senderName: 'Acme Studio LLC',
    senderDetails: '120 Market Street, Suite 400\nbilling@acmestudio.example',
    clientName: 'Northwind Corp',
    clientDetails: '500 Harbor Way\nap@northwind.example',
    items: [
      {
        id: 'item-1',
        description: 'Frontend Architecture & Design System',
        quantity: 1,
        unitPrice: 1200,
      },
      {
        id: 'item-2',
        description: 'Implementation & QA Sprint (Hours)',
        quantity: 12,
        unitPrice: 95,
      },
    ],
    discountMode: 'percent',
    discountValue: 0,
    taxPercent: 0,
    notes: 'Payment due within 14 days via bank transfer. Thank you for your business.',
  };
}

export function calculateInvoiceTotals(draft: InvoiceDraft): InvoiceTotals {
  const spec = CURRENCY_SPECS[draft.currency];
  const { decimals } = spec;

  if (draft.items.length === 0) {
    return {
      decimals,
      computedItems: [],
      subtotal: 0,
      discountAmount: 0,
      taxableAmount: 0,
      taxAmount: 0,
      grandTotal: 0,
      error: 'Add at least one line item.',
    };
  }

  let subtotal = 0;
  const computedItems: ComputedLineItem[] = [];

  for (let i = 0; i < draft.items.length; i++) {
    const item = draft.items[i];
    if (!item) continue;
    if (!Number.isFinite(item.quantity) || item.quantity < 0) {
      return {
        decimals,
        computedItems: [],
        subtotal: 0,
        discountAmount: 0,
        taxableAmount: 0,
        taxAmount: 0,
        grandTotal: 0,
        error: `Line #${i + 1}: Quantity must be 0 or greater.`,
      };
    }
    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      return {
        decimals,
        computedItems: [],
        subtotal: 0,
        discountAmount: 0,
        taxableAmount: 0,
        taxAmount: 0,
        grandTotal: 0,
        error: `Line #${i + 1}: Unit price must be 0 or greater.`,
      };
    }
    const lineTotal = roundMoney(item.quantity * item.unitPrice, decimals);
    subtotal = roundMoney(subtotal + lineTotal, decimals);
    computedItems.push({ ...item, lineTotal });
  }

  if (!Number.isFinite(draft.discountValue) || draft.discountValue < 0) {
    return {
      decimals,
      computedItems,
      subtotal,
      discountAmount: 0,
      taxableAmount: subtotal,
      taxAmount: 0,
      grandTotal: subtotal,
      error: 'Discount cannot be negative.',
    };
  }

  if (draft.discountMode === 'percent' && draft.discountValue > 100) {
    return {
      decimals,
      computedItems,
      subtotal,
      discountAmount: 0,
      taxableAmount: subtotal,
      taxAmount: 0,
      grandTotal: subtotal,
      error: 'Percentage discount cannot exceed 100%.',
    };
  }

  if (!Number.isFinite(draft.taxPercent) || draft.taxPercent < 0 || draft.taxPercent > 100) {
    return {
      decimals,
      computedItems,
      subtotal,
      discountAmount: 0,
      taxableAmount: subtotal,
      taxAmount: 0,
      grandTotal: subtotal,
      error: 'Tax percentage must be between 0% and 100%.',
    };
  }

  const rawDiscount =
    draft.discountMode === 'percent'
      ? roundMoney((subtotal * draft.discountValue) / 100, decimals)
      : roundMoney(draft.discountValue, decimals);
  const discountAmount = Math.min(subtotal, rawDiscount);
  const taxableAmount = Math.max(0, roundMoney(subtotal - discountAmount, decimals));
  const taxAmount = roundMoney((taxableAmount * draft.taxPercent) / 100, decimals);
  const grandTotal = roundMoney(taxableAmount + taxAmount, decimals);

  // Check WinAnsi compatibility across all user text fields
  const combinedText = [
    draft.invoiceNumber,
    draft.issueDate,
    draft.dueDate,
    draft.senderName,
    draft.senderDetails,
    draft.clientName,
    draft.clientDetails,
    draft.notes,
    ...draft.items.map((it) => it.description),
  ].join(' ');
  const badChars = findUnsupportedWinAnsi(combinedText);
  if (badChars.length > 0) {
    const shown = badChars
      .slice(0, 5)
      .map((c) => `"${c}"`)
      .join(', ');
    return {
      decimals,
      computedItems,
      subtotal,
      discountAmount,
      taxableAmount,
      taxAmount,
      grandTotal,
      error: `Built-in PDF standard fonts support WinAnsi (Western / Latin-1) characters only — remove ${shown}.`,
    };
  }

  return {
    decimals,
    computedItems,
    subtotal,
    discountAmount,
    taxableAmount,
    taxAmount,
    grandTotal,
    error: null,
  };
}

function wrapTextToWidth(
  text: string,
  maxWidth: number,
  measureWidth: (s: string) => number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n/g, '\n').split('\n')) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0] ?? '';
    for (let i = 1; i < words.length; i++) {
      const word = words[i] ?? '';
      const candidate = `${current} ${word}`;
      if (measureWidth(candidate) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    lines.push(current);
  }
  return lines;
}

export async function generateInvoicePdf(
  draft: InvoiceDraft,
): Promise<{ pdfBytes: Uint8Array<ArrayBuffer> | null; pageCount: number; error: string | null }> {
  const totals = calculateInvoiceTotals(draft);
  if (totals.error) {
    return { pdfBytes: null, pageCount: 0, error: totals.error };
  }

  if (!draft.senderName.trim()) {
    return { pdfBytes: null, pageCount: 0, error: 'Sender / business name is required.' };
  }
  if (!draft.clientName.trim()) {
    return { pdfBytes: null, pageCount: 0, error: 'Client / recipient name is required.' };
  }

  try {
    const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    doc.setTitle(`${draft.documentHeading} ${draft.invoiceNumber.trim() || ''}`.trim());
    doc.setAuthor(draft.senderName.trim());

    const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

    const pageWidth = 595.28; // A4 width
    const pageHeight = 841.89; // A4 height
    const margin = 48;
    const contentWidth = pageWidth - margin * 2;

    const primaryColor = rgb(0.11, 0.24, 0.48);
    const darkText = rgb(0.1, 0.12, 0.16);
    const mutedText = rgb(0.38, 0.42, 0.48);
    const borderGray = rgb(0.86, 0.88, 0.91);
    const stripeBg = rgb(0.965, 0.972, 0.982);

    let page = doc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    const drawRightText = (
      str: string,
      rightX: number,
      baselineY: number,
      size: number,
      bold = false,
      color = darkText,
    ) => {
      const f = bold ? fontBold : fontRegular;
      const w = f.widthOfTextAtSize(str, size);
      page.drawText(str, { x: rightX - w, y: baselineY, size, font: f, color });
    };

    // Header Row
    page.drawText(draft.documentHeading, {
      x: margin,
      y: y - 22,
      size: 22,
      font: fontBold,
      color: primaryColor,
    });

    const invNum = draft.invoiceNumber.trim() || '—';
    drawRightText(`# ${invNum}`, pageWidth - margin, y - 14, 12, true, darkText);
    if (draft.issueDate.trim()) {
      drawRightText(`Issued: ${draft.issueDate.trim()}`, pageWidth - margin, y - 30, 9.5, false, mutedText);
    }
    if (draft.dueDate.trim()) {
      drawRightText(`Due: ${draft.dueDate.trim()}`, pageWidth - margin, y - 44, 9.5, false, mutedText);
    }

    y -= 64;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 1.2,
      color: primaryColor,
    });

    // From / Bill To columns
    y -= 24;
    const colWidth = (contentWidth - 28) / 2;
    const rightColX = margin + colWidth + 28;

    page.drawText('FROM', { x: margin, y, size: 8.5, font: fontBold, color: mutedText });
    page.drawText('BILL TO', { x: rightColX, y, size: 8.5, font: fontBold, color: mutedText });
    y -= 15;

    page.drawText(draft.senderName.trim(), { x: margin, y, size: 11, font: fontBold, color: darkText });
    page.drawText(draft.clientName.trim(), { x: rightColX, y, size: 11, font: fontBold, color: darkText });
    y -= 14;

    const senderLines = draft.senderDetails.trim()
      ? wrapTextToWidth(draft.senderDetails.trim(), colWidth, (s) => fontRegular.widthOfTextAtSize(s, 9.5))
      : [];
    const clientLines = draft.clientDetails.trim()
      ? wrapTextToWidth(draft.clientDetails.trim(), colWidth, (s) => fontRegular.widthOfTextAtSize(s, 9.5))
      : [];

    const addressRows = Math.max(senderLines.length, clientLines.length);
    for (let i = 0; i < addressRows; i++) {
      const sLine = senderLines[i];
      const cLine = clientLines[i];
      if (sLine) {
        page.drawText(sLine, { x: margin, y, size: 9.5, font: fontRegular, color: mutedText });
      }
      if (cLine) {
        page.drawText(cLine, { x: rightColX, y, size: 9.5, font: fontRegular, color: mutedText });
      }
      y -= 13;
    }

    y -= 16;

    // Table geometry
    const descMaxW = 250;
    const qtyRightX = margin + 318;
    const unitRightX = margin + 408;
    const totalRightX = pageWidth - margin;

    const drawTableHeader = () => {
      page.drawRectangle({
        x: margin,
        y: y - 6,
        width: contentWidth,
        height: 22,
        color: primaryColor,
      });
      const white = rgb(1, 1, 1);
      page.drawText('Description', { x: margin + 8, y: y + 1, size: 9.5, font: fontBold, color: white });
      drawRightText('Qty', qtyRightX, y + 1, 9.5, true, white);
      drawRightText('Unit Price', unitRightX, y + 1, 9.5, true, white);
      drawRightText('Amount', totalRightX - 8, y + 1, 9.5, true, white);
      y -= 24;
    };

    drawTableHeader();

    for (let idx = 0; idx < totals.computedItems.length; idx++) {
      const item = totals.computedItems[idx];
      if (!item) continue;
      const descText = item.description.trim() || `Item ${idx + 1}`;
      const wrappedDesc = wrapTextToWidth(descText, descMaxW, (s) =>
        fontRegular.widthOfTextAtSize(s, 9.5),
      );
      const rowHeight = Math.max(22, wrappedDesc.length * 13 + 8);

      if (y - rowHeight < margin + 120) {
        page = doc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin - 10;
        drawTableHeader();
      }

      if (idx % 2 === 1) {
        page.drawRectangle({
          x: margin,
          y: y - rowHeight + 14,
          width: contentWidth,
          height: rowHeight,
          color: stripeBg,
        });
      }

      for (let lineIdx = 0; lineIdx < wrappedDesc.length; lineIdx++) {
        const line = wrappedDesc[lineIdx];
        if (line) {
          page.drawText(line, {
            x: margin + 8,
            y: y - lineIdx * 13,
            size: 9.5,
            font: fontRegular,
            color: darkText,
          });
        }
      }

      drawRightText(String(item.quantity), qtyRightX, y, 9.5, false, darkText);
      drawRightText(formatMoney(item.unitPrice, draft.currency), unitRightX, y, 9.5, false, darkText);
      drawRightText(
        formatMoney(item.lineTotal, draft.currency),
        totalRightX - 8,
        y,
        9.5,
        true,
        darkText,
      );

      y -= rowHeight;
      page.drawLine({
        start: { x: margin, y: y + 14 },
        end: { x: pageWidth - margin, y: y + 14 },
        thickness: 0.5,
        color: borderGray,
      });
    }

    // Totals block
    if (y < margin + 130) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin - 20;
    }

    y -= 8;
    const summaryLabelX = pageWidth - margin - 190;

    page.drawText('Subtotal', { x: summaryLabelX, y, size: 10, font: fontRegular, color: mutedText });
    drawRightText(formatMoney(totals.subtotal, draft.currency), totalRightX - 8, y, 10, false, darkText);
    y -= 16;

    if (totals.discountAmount > 0) {
      const discLabel =
        draft.discountMode === 'percent' ? `Discount (${draft.discountValue}%)` : 'Discount';
      page.drawText(discLabel, { x: summaryLabelX, y, size: 10, font: fontRegular, color: mutedText });
      drawRightText(
        `-${formatMoney(totals.discountAmount, draft.currency)}`,
        totalRightX - 8,
        y,
        10,
        false,
        darkText,
      );
      y -= 16;
    }

    if (draft.taxPercent > 0) {
      page.drawText(`Tax (${draft.taxPercent}%)`, {
        x: summaryLabelX,
        y,
        size: 10,
        font: fontRegular,
        color: mutedText,
      });
      drawRightText(formatMoney(totals.taxAmount, draft.currency), totalRightX - 8, y, 10, false, darkText);
      y -= 16;
    }

    page.drawLine({
      start: { x: summaryLabelX, y: y + 8 },
      end: { x: pageWidth - margin, y: y + 8 },
      thickness: 1,
      color: primaryColor,
    });
    y -= 8;

    page.drawText('Total Due', { x: summaryLabelX, y, size: 12, font: fontBold, color: primaryColor });
    drawRightText(
      formatMoney(totals.grandTotal, draft.currency),
      totalRightX - 8,
      y,
      12,
      true,
      primaryColor,
    );
    y -= 32;

    // Notes block
    if (draft.notes.trim()) {
      const noteLines = wrapTextToWidth(draft.notes.trim(), contentWidth, (s) =>
        fontRegular.widthOfTextAtSize(s, 9),
      );
      if (y - noteLines.length * 12 < margin) {
        page = doc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin - 20;
      }
      page.drawText('NOTES / PAYMENT TERMS', {
        x: margin,
        y,
        size: 8.5,
        font: fontBold,
        color: mutedText,
      });
      y -= 14;
      for (const line of noteLines) {
        if (line) {
          page.drawText(line, { x: margin, y, size: 9, font: fontRegular, color: mutedText });
        }
        y -= 12;
      }
    }

    const saved = await doc.save();
    return {
      pdfBytes: new Uint8Array(saved),
      pageCount: doc.getPageCount(),
      error: null,
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    return {
      pdfBytes: null,
      pageCount: 0,
      error: `Failed to generate invoice PDF: ${raw}`,
    };
  }
}
