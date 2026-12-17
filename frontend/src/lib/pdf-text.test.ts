import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyPdfError, extractPdfPageTexts, inspectPdf, textItemsToText } from './pdf-text';
import { getPdfJs } from './pdf-thumbnails';

vi.mock('./pdf-thumbnails', () => ({ getPdfJs: vi.fn() }));

const PDF_BYTES = new TextEncoder().encode('%PDF-1.7 fake');

class NamedError extends Error {
  constructor(name: string, message = name) {
    super(message);
    this.name = name;
  }
}

/** A stand-in for pdf.js: `pages[i]` is the text of page i + 1. */
function fakePdf(pages: string[], options: { openError?: Error; pageError?: Error } = {}) {
  const destroy = vi.fn(() => Promise.resolve());
  const cleaned: number[] = [];
  const doc = {
    numPages: pages.length,
    getPage: vi.fn((pageNumber: number) =>
      Promise.resolve({
        getTextContent: () =>
          options.pageError
            ? Promise.reject(options.pageError)
            : Promise.resolve({ items: [{ str: pages[pageNumber - 1] ?? '', hasEOL: false }] }),
        cleanup: () => {
          cleaned.push(pageNumber);
        },
      }),
    ),
  };
  const getDocument = vi.fn(() => ({
    promise: options.openError ? Promise.reject(options.openError) : Promise.resolve(doc),
    destroy,
  }));
  vi.mocked(getPdfJs).mockResolvedValue({ getDocument } as unknown as Awaited<ReturnType<typeof getPdfJs>>);
  return { destroy, cleaned, getDocument };
}

beforeEach(() => {
  vi.mocked(getPdfJs).mockReset();
});

describe('classifyPdfError', () => {
  it('recognises a password-protected PDF', () => {
    const problem = classifyPdfError(new NamedError('PasswordException', 'No password given'));
    expect(problem.kind).toBe('encrypted');
    expect(problem.message).toContain('password');
  });

  it('recognises an invalid or damaged PDF', () => {
    for (const error of [
      new NamedError('InvalidPDFException'),
      new NamedError('MissingPDFException'),
      new NamedError('FormatError'),
      new Error('Invalid PDF structure.'),
    ]) {
      expect(classifyPdfError(error).kind).toBe('invalid');
    }
  });

  it('reports anything else as a failure, keeping the reason when there is one', () => {
    expect(classifyPdfError(new Error('boom'))).toEqual({ kind: 'failed', message: 'The PDF could not be read (boom).' });
    expect(classifyPdfError('plain string').message).toContain('plain string');
    for (const odd of [null, undefined, 42, {}]) {
      expect(classifyPdfError(odd)).toEqual({ kind: 'failed', message: 'The PDF could not be read.' });
    }
  });
});

describe('textItemsToText', () => {
  it('joins items and breaks lines where pdf.js says a line ends', () => {
    expect(textItemsToText([{ str: 'Hello', hasEOL: false }, { str: ' ', hasEOL: false }, { str: 'world', hasEOL: true }, { str: 'Next', hasEOL: false }])).toBe(
      'Hello world\nNext',
    );
  });

  it('skips marked-content markers and malformed items', () => {
    expect(textItemsToText([{ type: 'beginMarkedContent' }, null, 7, 'x', { str: 5 }, { str: 'ok', hasEOL: false }])).toBe('ok');
  });

  it('trims trailing blanks, collapses long runs of blank lines and trims the ends', () => {
    expect(textItemsToText([{ str: '  a   ', hasEOL: true }, { str: '', hasEOL: true }, { str: '', hasEOL: true }, { str: '', hasEOL: true }, { str: 'b  ', hasEOL: true }])).toBe(
      'a\n\nb',
    );
  });

  it('returns an empty string for empty or non-array input', () => {
    expect(textItemsToText([])).toBe('');
    for (const bad of [null, undefined, 'text', {}, 3]) expect(textItemsToText(bad)).toBe('');
  });
});

describe('inspectPdf', () => {
  it('reports the page count and releases the document', async () => {
    const pdf = fakePdf(['a', 'b', 'c']);
    expect(await inspectPdf(PDF_BYTES)).toEqual({ totalPages: 3, problem: null });
    expect(pdf.destroy).toHaveBeenCalled();
  });

  it('reports an encrypted PDF', async () => {
    const pdf = fakePdf([], { openError: new NamedError('PasswordException') });
    const info = await inspectPdf(PDF_BYTES);
    expect(info.totalPages).toBe(0);
    expect(info.problem?.kind).toBe('encrypted');
    expect(pdf.destroy).toHaveBeenCalled();
  });

  it('reports a damaged PDF', async () => {
    fakePdf([], { openError: new NamedError('InvalidPDFException') });
    expect((await inspectPdf(PDF_BYTES)).problem?.kind).toBe('invalid');
  });

  it('rejects empty and tiny input without loading pdf.js', async () => {
    expect((await inspectPdf(new Uint8Array(0))).problem?.kind).toBe('invalid');
    expect((await inspectPdf(new Uint8Array([1, 2]))).problem?.kind).toBe('invalid');
    expect(getPdfJs).not.toHaveBeenCalled();
  });

  it('returns quietly when it is already aborted, or aborted while opening', async () => {
    const aborted = new AbortController();
    aborted.abort();
    expect(await inspectPdf(PDF_BYTES, aborted.signal)).toEqual({ totalPages: 0, problem: null });
    expect(getPdfJs).not.toHaveBeenCalled();

    const controller = new AbortController();
    fakePdf([], { openError: new Error('destroyed') });
    const pending = inspectPdf(PDF_BYTES, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ totalPages: 0, problem: null });
  });
});

describe('extractPdfPageTexts', () => {
  it('reads the requested pages in the requested order, and cleans up each page', async () => {
    const pdf = fakePdf(['one', 'two', 'three', 'four']);
    const seen: number[] = [];
    const outcome = await extractPdfPageTexts({ pdfBytes: PDF_BYTES, pageNumbers: [3, 1], onPage: (page) => seen.push(page.pageNumber) });
    expect(outcome).toEqual({
      pages: [
        { pageNumber: 3, text: 'three' },
        { pageNumber: 1, text: 'one' },
      ],
      totalPages: 4,
      cancelled: false,
      problem: null,
    });
    expect(seen).toEqual([3, 1]);
    expect(pdf.cleaned).toEqual([3, 1]);
    expect(pdf.destroy).toHaveBeenCalled();
  });

  it('skips pages that do not exist and numbers that are not pages', async () => {
    fakePdf(['one', 'two']);
    const outcome = await extractPdfPageTexts({ pdfBytes: PDF_BYTES, pageNumbers: [0, -1, 1.5, Number.NaN, 3, 2] });
    expect(outcome.pages.map((page) => page.pageNumber)).toEqual([2]);
  });

  it('returns no pages for an empty list', async () => {
    fakePdf(['one']);
    const outcome = await extractPdfPageTexts({ pdfBytes: PDF_BYTES, pageNumbers: [] });
    expect(outcome).toMatchObject({ pages: [], totalPages: 1, cancelled: false, problem: null });
  });

  it('stops when aborted part-way and keeps what it has read', async () => {
    fakePdf(['one', 'two', 'three']);
    const controller = new AbortController();
    const outcome = await extractPdfPageTexts({
      pdfBytes: PDF_BYTES,
      pageNumbers: [1, 2, 3],
      signal: controller.signal,
      onPage: () => controller.abort(),
    });
    expect(outcome.cancelled).toBe(true);
    expect(outcome.pages.map((page) => page.pageNumber)).toEqual([1]);
  });

  it('is cancelled without touching pdf.js when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const outcome = await extractPdfPageTexts({ pdfBytes: PDF_BYTES, pageNumbers: [1], signal: controller.signal });
    expect(outcome).toMatchObject({ cancelled: true, pages: [], problem: null });
    expect(getPdfJs).not.toHaveBeenCalled();
  });

  it('reports an encrypted PDF', async () => {
    const pdf = fakePdf([], { openError: new NamedError('PasswordException') });
    const outcome = await extractPdfPageTexts({ pdfBytes: PDF_BYTES, pageNumbers: [1] });
    expect(outcome.problem?.kind).toBe('encrypted');
    expect(outcome.cancelled).toBe(false);
    expect(pdf.destroy).toHaveBeenCalled();
  });

  it('reports a page that cannot be read, and still cleans up', async () => {
    const pdf = fakePdf(['one'], { pageError: new Error('bad stream') });
    const outcome = await extractPdfPageTexts({ pdfBytes: PDF_BYTES, pageNumbers: [1] });
    expect(outcome.problem).toEqual({ kind: 'failed', message: 'The PDF could not be read (bad stream).' });
    expect(pdf.cleaned).toEqual([1]);
  });

  it('rejects empty and tiny input without loading pdf.js', async () => {
    expect((await extractPdfPageTexts({ pdfBytes: new Uint8Array(0), pageNumbers: [1] })).problem?.kind).toBe('invalid');
    expect((await extractPdfPageTexts({ pdfBytes: new Uint8Array([37, 80]), pageNumbers: [1] })).problem?.kind).toBe('invalid');
    expect(getPdfJs).not.toHaveBeenCalled();
  });

  it('hands pdf.js a copy of the bytes, so the caller keeps its own', async () => {
    const pdf = fakePdf(['one']);
    await extractPdfPageTexts({ pdfBytes: PDF_BYTES, pageNumbers: [1] });
    const firstCall = (pdf.getDocument.mock.calls as unknown as [{ data: Uint8Array }][])[0];
    expect(firstCall?.[0].data).not.toBe(PDF_BYTES);
    expect(Array.from(firstCall?.[0].data ?? [])).toEqual(Array.from(PDF_BYTES));
  });
});
