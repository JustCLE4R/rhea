/**
 * Pure PDF inspection, reordering, and merging logic.
 * `pdf-lib` is dynamically imported inside async functions so the tool chunk stays tiny.
 */

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;
export const DEFAULT_MERGED_FILENAME = 'merged.pdf';

export interface PdfMergeSource {
  name: string;
  bytes: Uint8Array;
}

export interface PdfInspectResult {
  pageCount: number;
  error: string | null;
}

export interface PdfMergeResult {
  pdfBytes: Uint8Array<ArrayBuffer> | null;
  totalPages: number;
  error: string | null;
}

/**
 * Checks whether the first 1,024 bytes contain the `%PDF-` header (ISO 32000-1 §7.5.2).
 */
export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  const limit = Math.min(bytes.byteLength - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

function formatPdfLoadError(err: unknown, label: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/encrypt|password/i.test(raw)) {
    return `${label}: PDF is password-protected or encrypted. Decrypt it before merging locally.`;
  }
  return `${label}: Unable to parse PDF structure — the file appears corrupted or truncated.`;
}

export async function inspectPdfBytes(
  bytes: Uint8Array,
  fileName = 'Document',
): Promise<PdfInspectResult> {
  if (bytes.byteLength === 0) {
    return { pageCount: 0, error: `${fileName}: File is empty (0 bytes).` };
  }
  if (!hasPdfMagicBytes(bytes)) {
    return {
      pageCount: 0,
      error: `${fileName}: Missing "%PDF-" file header — not a valid PDF document.`,
    };
  }

  try {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const pageCount = doc.getPageCount();
    if (pageCount < 1) {
      return { pageCount: 0, error: `${fileName}: PDF contains 0 pages.` };
    }
    return { pageCount, error: null };
  } catch (err) {
    return { pageCount: 0, error: formatPdfLoadError(err, fileName) };
  }
}

export function reorderItems<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

export function normalizePdfFileName(raw: string, fallback = DEFAULT_MERGED_FILENAME): string {
  const trimmed = raw.trim().replace(/[<>:"/\\|?*]+/g, '-');
  if (!trimmed) return fallback;
  return trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`;
}

export async function mergePdfDocuments(
  sources: readonly PdfMergeSource[],
): Promise<PdfMergeResult> {
  if (sources.length === 0) {
    return { pdfBytes: null, totalPages: 0, error: null };
  }
  if (sources.length < 2) {
    return {
      pdfBytes: null,
      totalPages: 0,
      error: 'Add at least 2 PDF files to merge into a combined document.',
    };
  }

  for (const src of sources) {
    if (!hasPdfMagicBytes(src.bytes)) {
      return {
        pdfBytes: null,
        totalPages: 0,
        error: `${src.name}: Missing "%PDF-" file header — not a valid PDF document.`,
      };
    }
  }

  try {
    const { PDFDocument } = await import('pdf-lib');
    const merged = await PDFDocument.create();
    let totalPages = 0;

    for (const src of sources) {
      let srcDoc;
      try {
        srcDoc = await PDFDocument.load(src.bytes, { updateMetadata: false });
      } catch (err) {
        return { pdfBytes: null, totalPages: 0, error: formatPdfLoadError(err, src.name) };
      }
      const indices = srcDoc.getPageIndices();
      const copiedPages = await merged.copyPages(srcDoc, indices);
      for (const page of copiedPages) {
        merged.addPage(page);
        totalPages += 1;
      }
    }

    const saved = await merged.save();
    return {
      pdfBytes: new Uint8Array(saved),
      totalPages,
      error: null,
    };
  } catch (err) {
    return {
      pdfBytes: null,
      totalPages: 0,
      error: formatPdfLoadError(err, 'Merge'),
    };
  }
}
