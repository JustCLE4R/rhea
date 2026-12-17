/**
 * Browser-only PDF text-layer reader: page counts, "is this PDF encrypted or broken?", and the
 * embedded text of chosen pages. Shares the lazily loaded `pdfjs-dist` and its locally bundled
 * worker with `pdf-thumbnails.ts` (no second worker, no CDN).
 */
import { getPdfJs } from './pdf-thumbnails';

export type PdfProblemKind = 'encrypted' | 'invalid' | 'failed';

export interface PdfProblem {
  kind: PdfProblemKind;
  /** Plain words, ready to show to a person. */
  message: string;
}

export interface PdfInfo {
  totalPages: number;
  problem: PdfProblem | null;
}

export interface PdfPageText {
  /** 1-based page number in the source PDF. */
  pageNumber: number;
  text: string;
}

export interface ExtractPdfTextOptions {
  pdfBytes: Uint8Array;
  /** 1-based pages to read, in the order they should be returned. Out-of-range numbers are skipped. */
  pageNumbers: readonly number[];
  signal?: AbortSignal;
  /** Called as each page finishes. */
  onPage?: (page: PdfPageText) => void;
}

export interface ExtractPdfTextOutcome {
  pages: PdfPageText[];
  totalPages: number;
  cancelled: boolean;
  problem: PdfProblem | null;
}

/** Turns whatever pdf.js threw into a message a person can act on. */
export function classifyPdfError(error: unknown): PdfProblem {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String((error as { name: unknown }).name) : '';
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (name === 'PasswordException') {
    return { kind: 'encrypted', message: 'This PDF is password-protected. Remove the password, then open it again.' };
  }
  if (name === 'InvalidPDFException' || name === 'MissingPDFException' || name === 'FormatError' || /invalid pdf/i.test(message)) {
    return { kind: 'invalid', message: 'This file is not a valid PDF, or it is damaged.' };
  }
  return { kind: 'failed', message: `The PDF could not be read${message ? ` (${message})` : ''}.` };
}

/**
 * Joins pdf.js text items into text: each item's string in order, with a line break wherever pdf.js
 * says a line ends. Items without a string (marked-content markers) and malformed items are skipped.
 */
export function textItemsToText(items: unknown): string {
  if (!Array.isArray(items)) return '';
  let text = '';
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    const { str, hasEOL } = item as { str?: unknown; hasEOL?: unknown };
    if (typeof str !== 'string') continue;
    text += str;
    if (hasEOL === true) text += '\n';
  }
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const NOT_A_PDF: PdfProblem = { kind: 'invalid', message: 'This file is not a valid PDF, or it is damaged.' };

/** Opens a PDF just far enough to learn its page count, or why it cannot be read. */
export async function inspectPdf(pdfBytes: Uint8Array, signal?: AbortSignal): Promise<PdfInfo> {
  if (pdfBytes.byteLength < 5) return { totalPages: 0, problem: NOT_A_PDF };
  if (signal?.aborted) return { totalPages: 0, problem: null };
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument({ data: pdfBytes.slice() });
  const onAbort = () => {
    void task.destroy();
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const doc = await task.promise;
    return { totalPages: doc.numPages, problem: null };
  } catch (error) {
    if (signal?.aborted) return { totalPages: 0, problem: null };
    return { totalPages: 0, problem: classifyPdfError(error) };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await task.destroy();
  }
}

/** Reads the embedded text of the chosen pages. A scanned page simply comes back with little or no text. */
export async function extractPdfPageTexts(opts: ExtractPdfTextOptions): Promise<ExtractPdfTextOutcome> {
  const empty = (partial: Partial<ExtractPdfTextOutcome>): ExtractPdfTextOutcome => ({
    pages: [],
    totalPages: 0,
    cancelled: false,
    problem: null,
    ...partial,
  });
  if (opts.pdfBytes.byteLength < 5) return empty({ problem: NOT_A_PDF });
  if (opts.signal?.aborted) return empty({ cancelled: true });

  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument({ data: opts.pdfBytes.slice() });
  const onAbort = () => {
    void task.destroy();
  };
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  const pages: PdfPageText[] = [];
  let totalPages = 0;
  try {
    const doc = await task.promise;
    totalPages = doc.numPages;
    for (const pageNumber of opts.pageNumbers) {
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > totalPages) continue;
      if (opts.signal?.aborted) return { pages, totalPages, cancelled: true, problem: null };
      const page = await doc.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const item: PdfPageText = { pageNumber, text: textItemsToText(content.items) };
        pages.push(item);
        opts.onPage?.(item);
      } finally {
        page.cleanup();
      }
    }
    return { pages, totalPages, cancelled: false, problem: null };
  } catch (error) {
    if (opts.signal?.aborted) return { pages, totalPages, cancelled: true, problem: null };
    return { pages, totalPages, cancelled: false, problem: classifyPdfError(error) };
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
    await task.destroy();
  }
}
