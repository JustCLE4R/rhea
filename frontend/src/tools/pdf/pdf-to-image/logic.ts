/**
 * Pure, DOM-free PDF header check, page-range parser, filename formatter, and ZIP packager.
 * Browser Canvas + `pdfjs-dist` rendering lives separately in `./render.ts`.
 */

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;

export type ImageOutputFormat = 'png' | 'jpeg';
export type RenderScaleOption = '1' | '1.5' | '2';

export interface ZipImageEntry {
  fileName: string;
  bytes: Uint8Array;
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
    const raw = err instanceof Error ? err.message : String(err);
    if (/encrypt|password/i.test(raw)) {
      return {
        pageCount: 0,
        error: 'This PDF is password-protected or encrypted. Decrypt it before rendering locally.',
      };
    }
    return {
      pageCount: 0,
      error: 'Unable to parse PDF structure — the file appears corrupted or truncated.',
    };
  }
}

/**
 * Parses 1-based page expressions (`"1-3, 5"`) against `maxPages`, deduplicating in first-seen order.
 */
export function parsePageRangeExpression(
  expression: string,
  maxPages: number,
): { pages: number[]; error: string | null } {
  const trimmed = expression.trim();
  if (!trimmed) {
    return { pages: [], error: null };
  }
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    return { pages: [], error: 'Load a valid PDF with at least 1 page first.' };
  }

  const result: number[] = [];
  const seen = new Set<number>();

  for (const rawSeg of trimmed.split(',')) {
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
        return { pages: [], error: `Page numbers start at 1 (got "${token}").` };
      }
      if (page > maxPages) {
        return {
          pages: [],
          error: `Page ${page} exceeds the document's ${maxPages} ${maxPages === 1 ? 'page' : 'pages'}.`,
        };
      }
      if (!seen.has(page)) {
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
        return { pages: [], error: `Page numbers start at 1 (got "${token}").` };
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
        if (!seen.has(p)) {
          seen.add(p);
          result.push(p);
        }
      }
      continue;
    }

    return {
      pages: [],
      error: `Invalid page token "${token}": use 1-based page numbers or ranges like "1-3, 5".`,
    };
  }

  return { pages: result, error: null };
}

export function stripPdfExtension(fileName: string): string {
  const base = fileName.trim().replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*]+/g, '-');
  return base || 'document';
}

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

export function formatRenderedImageFilename(
  pdfFileName: string,
  pageNumber: number,
  totalPages: number,
  format: ImageOutputFormat,
): string {
  const base = stripPdfExtension(pdfFileName);
  const padWidth = Math.max(2, String(totalPages).length);
  const ext = format === 'png' ? 'png' : 'jpg';
  return `${base}-page-${String(pageNumber).padStart(padWidth, '0')}.${ext}`;
}

export async function packImagesToZip(
  items: readonly ZipImageEntry[],
): Promise<{ zipBytes: Uint8Array<ArrayBuffer> | null; error: string | null }> {
  if (items.length === 0) {
    return { zipBytes: null, error: 'No rendered images available to package.' };
  }
  try {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    for (const item of items) {
      zip.file(item.fileName, item.bytes);
    }
    const raw = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
    return { zipBytes: new Uint8Array(raw), error: null };
  } catch {
    return { zipBytes: null, error: 'Failed to create ZIP archive.' };
  }
}
