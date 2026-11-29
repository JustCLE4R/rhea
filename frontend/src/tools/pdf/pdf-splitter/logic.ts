/**
 * Pure page-range parser, PDF extractor, and chunk-to-ZIP splitter.
 * `pdf-lib` and `jszip` are dynamically imported inside async functions only.
 */

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;

export interface ParsedPageRange {
  /** 1-based page numbers in requested order. */
  pages: number[];
  error: string | null;
}

export interface PageChunkSpec {
  startPage: number;
  endPage: number;
  pages: number[];
}

export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  const limit = Math.min(bytes.byteLength - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

function formatPdfError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/encrypt|password/i.test(raw)) {
    return 'This PDF is password-protected or encrypted. Decrypt it before splitting locally.';
  }
  return 'Unable to parse PDF structure — the file appears corrupted or truncated.';
}

export async function inspectPdfPageCount(
  bytes: Uint8Array,
): Promise<{ pageCount: number; error: string | null }> {
  if (bytes.byteLength === 0) {
    return { pageCount: 0, error: 'File is empty (0 bytes).' };
  }
  if (!hasPdfMagicBytes(bytes)) {
    return { pageCount: 0, error: 'Missing "%PDF-" file header — not a valid PDF document.' };
  }
  try {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const count = doc.getPageCount();
    if (count < 1) {
      return { pageCount: 0, error: 'PDF contains 0 pages.' };
    }
    return { pageCount: count, error: null };
  } catch (err) {
    return { pageCount: 0, error: formatPdfError(err) };
  }
}

/**
 * Parses custom page expressions such as `"1-3, 5, 8-10"` against `maxPages`.
 * Empty input returns `{ pages: [], error: null }`.
 */
export function parsePageRangeExpression(
  expression: string,
  maxPages: number,
  options: { deduplicate?: boolean } = {},
): ParsedPageRange {
  const trimmed = expression.trim();
  if (!trimmed) {
    return { pages: [], error: null };
  }
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    return { pages: [], error: 'Load a valid PDF with at least 1 page first.' };
  }

  const deduplicate = options.deduplicate ?? true;
  const rawSegments = trimmed.split(',');
  const result: number[] = [];
  const seen = new Set<number>();

  for (const rawSeg of rawSegments) {
    const token = rawSeg.trim();
    if (!token) {
      return {
        pages: [],
        error: 'Empty segment in page expression — remove extra commas (e.g. use "1-3, 5").',
      };
    }

    if (/^\d+$/.test(token)) {
      const page = Number(token);
      if (!Number.isSafeInteger(page) || page < 1) {
        return {
          pages: [],
          error: `Page numbers start at 1 (got "${token}").`,
        };
      }
      if (page > maxPages) {
        return {
          pages: [],
          error: `Page ${page} exceeds the document's ${maxPages} ${maxPages === 1 ? 'page' : 'pages'}.`,
        };
      }
      if (!deduplicate || !seen.has(page)) {
        seen.add(page);
        result.push(page);
      }
      continue;
    }

    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < 1) {
        return {
          pages: [],
          error: `Page numbers start at 1 (got "${token}").`,
        };
      }
      if (start > end) {
        return {
          pages: [],
          error: `Reversed range "${token}": start page (${start}) must be less than or equal to end page (${end}).`,
        };
      }
      if (end > maxPages) {
        return {
          pages: [],
          error: `Range "${token}" exceeds the document's ${maxPages} ${maxPages === 1 ? 'page' : 'pages'}.`,
        };
      }
      for (let p = start; p <= end; p++) {
        if (!deduplicate || !seen.has(p)) {
          seen.add(p);
          result.push(p);
        }
      }
      continue;
    }

    return {
      pages: [],
      error: `Invalid page token "${token}": use 1-based page numbers or ranges like "1-3, 5, 8-10".`,
    };
  }

  return { pages: result, error: null };
}

export function buildPageChunks(
  totalPages: number,
  pagesPerChunk: number,
): { chunks: PageChunkSpec[]; error: string | null } {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return { chunks: [], error: 'Document must contain at least 1 page.' };
  }
  if (!Number.isInteger(pagesPerChunk) || pagesPerChunk < 1) {
    return { chunks: [], error: 'Chunk size must be a whole number of at least 1 page.' };
  }
  if (pagesPerChunk > totalPages) {
    return {
      chunks: [
        {
          startPage: 1,
          endPage: totalPages,
          pages: Array.from({ length: totalPages }, (_, i) => i + 1),
        },
      ],
      error: null,
    };
  }

  const chunks: PageChunkSpec[] = [];
  for (let start = 1; start <= totalPages; start += pagesPerChunk) {
    const end = Math.min(totalPages, start + pagesPerChunk - 1);
    const pages: number[] = [];
    for (let p = start; p <= end; p++) {
      pages.push(p);
    }
    chunks.push({ startPage: start, endPage: end, pages });
  }
  return { chunks, error: null };
}

export function stripPdfExtension(fileName: string): string {
  const base = fileName.trim().replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*]+/g, '-');
  return base || 'document';
}

/**
 * Collapses sorted unique 1-based page numbers into compact range notation (`[1,2,3,5,8,9]` -> `"1-3, 5, 8-9"`).
 */
export function formatPagesAsRangeExpression(pages: readonly number[]): string {
  const sorted = [...new Set(pages.filter((p) => Number.isInteger(p) && p >= 1))].sort(
    (a, b) => a - b,
  );
  if (sorted.length === 0) return '';

  const parts: string[] = [];
  let runStart = sorted[0] ?? 1;
  let prev = runStart;

  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    if (curr === undefined) continue;
    if (curr === prev + 1) {
      prev = curr;
    } else {
      parts.push(runStart === prev ? `${runStart}` : `${runStart}-${prev}`);
      runStart = curr;
      prev = curr;
    }
  }
  parts.push(runStart === prev ? `${runStart}` : `${runStart}-${prev}`);
  return parts.join(', ');
}

export function togglePageInSelection(
  currentPages: readonly number[],
  pageNumber: number,
  maxPages: number,
): string {
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > maxPages) {
    return formatPagesAsRangeExpression(currentPages);
  }
  const set = new Set(currentPages);
  if (set.has(pageNumber)) {
    set.delete(pageNumber);
  } else {
    set.add(pageNumber);
  }
  return formatPagesAsRangeExpression([...set]);
}

export async function extractPdfPages(
  sourceBytes: Uint8Array,
  oneBasedPages: readonly number[],
): Promise<{ pdfBytes: Uint8Array<ArrayBuffer> | null; pageCount: number; error: string | null }> {
  if (oneBasedPages.length === 0) {
    return { pdfBytes: null, pageCount: 0, error: 'Enter at least one page or range to extract.' };
  }
  if (!hasPdfMagicBytes(sourceBytes)) {
    return {
      pdfBytes: null,
      pageCount: 0,
      error: 'Missing "%PDF-" file header — not a valid PDF document.',
    };
  }

  try {
    const { PDFDocument } = await import('pdf-lib');
    const srcDoc = await PDFDocument.load(sourceBytes, { updateMetadata: false });
    const maxPages = srcDoc.getPageCount();
    for (const p of oneBasedPages) {
      if (!Number.isInteger(p) || p < 1 || p > maxPages) {
        return {
          pdfBytes: null,
          pageCount: 0,
          error: `Page ${p} is outside valid bounds (1–${maxPages}).`,
        };
      }
    }

    const outDoc = await PDFDocument.create();
    const zeroBased = oneBasedPages.map((p) => p - 1);
    const copied = await outDoc.copyPages(srcDoc, zeroBased);
    for (const page of copied) {
      outDoc.addPage(page);
    }

    const saved = await outDoc.save();
    return {
      pdfBytes: new Uint8Array(saved),
      pageCount: copied.length,
      error: null,
    };
  } catch (err) {
    return { pdfBytes: null, pageCount: 0, error: formatPdfError(err) };
  }
}

export async function splitPdfToZip(
  sourceBytes: Uint8Array,
  baseName: string,
  pagesPerChunk: number,
): Promise<{ zipBytes: Uint8Array<ArrayBuffer> | null; partCount: number; error: string | null }> {
  if (!hasPdfMagicBytes(sourceBytes)) {
    return {
      zipBytes: null,
      partCount: 0,
      error: 'Missing "%PDF-" file header — not a valid PDF document.',
    };
  }

  try {
    const [{ PDFDocument }, { default: JSZip }] = await Promise.all([
      import('pdf-lib'),
      import('jszip'),
    ]);

    const srcDoc = await PDFDocument.load(sourceBytes, { updateMetadata: false });
    const totalPages = srcDoc.getPageCount();
    const { chunks, error } = buildPageChunks(totalPages, pagesPerChunk);
    if (error || chunks.length === 0) {
      return { zipBytes: null, partCount: 0, error: error ?? 'No pages to split.' };
    }

    const padWidth = Math.max(2, String(totalPages).length);
    const safeBase = stripPdfExtension(baseName);
    const zip = new JSZip();

    for (const chunk of chunks) {
      const partDoc = await PDFDocument.create();
      const copied = await partDoc.copyPages(
        srcDoc,
        chunk.pages.map((p) => p - 1),
      );
      for (const page of copied) {
        partDoc.addPage(page);
      }
      const partBytes = await partDoc.save();
      const startPad = String(chunk.startPage).padStart(padWidth, '0');
      const endPad = String(chunk.endPage).padStart(padWidth, '0');
      const entryName =
        pagesPerChunk === 1
          ? `${safeBase}-page-${startPad}.pdf`
          : chunk.startPage === chunk.endPage
            ? `${safeBase}-pages-${startPad}.pdf`
            : `${safeBase}-pages-${startPad}-${endPad}.pdf`;
      zip.file(entryName, partBytes);
    }

    const rawZip = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    return {
      zipBytes: new Uint8Array(rawZip),
      partCount: chunks.length,
      error: null,
    };
  } catch (err) {
    return { zipBytes: null, partCount: 0, error: formatPdfError(err) };
  }
}
