/**
 * Pure page rotation, reordering, deletion guard, and PDF export logic.
 * `pdf-lib` is dynamically imported inside async functions only.
 */

export const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;

export type RotationDegrees = 0 | 90 | 180 | 270;

export interface OrganizedPageItem {
  id: string;
  /** 1-based page number in the original uploaded document. */
  originalPageNumber: number;
  originalRotation: RotationDegrees;
  addedRotation: RotationDegrees;
  widthPt: number;
  heightPt: number;
  deleted: boolean;
}

export function normalizeRotation(deg: number): RotationDegrees {
  const mod = ((Math.round(deg) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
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
    return 'This PDF is password-protected or encrypted. Decrypt it before organizing pages locally.';
  }
  return 'Unable to parse PDF structure — the file appears corrupted or truncated.';
}

export async function inspectPdfPages(
  bytes: Uint8Array,
): Promise<{ pages: OrganizedPageItem[]; error: string | null }> {
  if (bytes.byteLength === 0) {
    return { pages: [], error: 'File is empty (0 bytes).' };
  }
  if (!hasPdfMagicBytes(bytes)) {
    return { pages: [], error: 'Missing "%PDF-" file header — not a valid PDF document.' };
  }

  try {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const count = doc.getPageCount();
    if (count < 1) {
      return { pages: [], error: 'PDF contains 0 pages.' };
    }

    const pages: OrganizedPageItem[] = [];
    for (let i = 0; i < count; i++) {
      const page = doc.getPage(i);
      const { width, height } = page.getSize();
      const origRot = normalizeRotation(page.getRotation().angle);
      pages.push({
        id: `page-${i + 1}`,
        originalPageNumber: i + 1,
        originalRotation: origRot,
        addedRotation: 0,
        widthPt: Math.round(width),
        heightPt: Math.round(height),
        deleted: false,
      });
    }
    return { pages, error: null };
  } catch (err) {
    return { pages: [], error: formatPdfError(err) };
  }
}

export function rotatePageItem(
  pages: readonly OrganizedPageItem[],
  id: string,
  delta: 90 | 180 | 270,
): OrganizedPageItem[] {
  return pages.map((item) =>
    item.id === id
      ? { ...item, addedRotation: normalizeRotation(item.addedRotation + delta) }
      : item,
  );
}

export function rotateAllActivePages(
  pages: readonly OrganizedPageItem[],
  delta: 90 | 180 | 270,
): OrganizedPageItem[] {
  return pages.map((item) =>
    item.deleted
      ? item
      : { ...item, addedRotation: normalizeRotation(item.addedRotation + delta) },
  );
}

export function movePageItem(
  pages: readonly OrganizedPageItem[],
  fromIndex: number,
  toIndex: number,
): OrganizedPageItem[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= pages.length ||
    toIndex >= pages.length
  ) {
    return [...pages];
  }
  const next = [...pages];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

export function toggleDeletePageItem(
  pages: readonly OrganizedPageItem[],
  id: string,
): { pages: OrganizedPageItem[]; error: string | null } {
  const target = pages.find((p) => p.id === id);
  if (!target) {
    return { pages: [...pages], error: null };
  }

  // Restoring a deleted page is always allowed
  if (target.deleted) {
    return {
      pages: pages.map((p) => (p.id === id ? { ...p, deleted: false } : p)),
      error: null,
    };
  }

  const activeCount = pages.filter((p) => !p.deleted).length;
  if (activeCount <= 1) {
    return {
      pages: [...pages],
      error: 'Cannot delete every page — at least one page must remain in the exported PDF.',
    };
  }

  return {
    pages: pages.map((p) => (p.id === id ? { ...p, deleted: true } : p)),
    error: null,
  };
}

export async function exportOrganizedPdf(
  sourceBytes: Uint8Array,
  pages: readonly OrganizedPageItem[],
): Promise<{
  pdfBytes: Uint8Array<ArrayBuffer> | null;
  exportedPageCount: number;
  error: string | null;
}> {
  const kept = pages.filter((p) => !p.deleted);
  if (kept.length === 0) {
    return {
      pdfBytes: null,
      exportedPageCount: 0,
      error: 'Cannot export an empty PDF — restore at least one page.',
    };
  }
  if (!hasPdfMagicBytes(sourceBytes)) {
    return {
      pdfBytes: null,
      exportedPageCount: 0,
      error: 'Missing "%PDF-" file header — not a valid PDF document.',
    };
  }

  try {
    const { PDFDocument, degrees } = await import('pdf-lib');
    const srcDoc = await PDFDocument.load(sourceBytes, { updateMetadata: false });
    const outDoc = await PDFDocument.create();

    const indices = kept.map((item) => item.originalPageNumber - 1);
    const copied = await outDoc.copyPages(srcDoc, indices);

    for (let i = 0; i < copied.length; i++) {
      const page = copied[i];
      const spec = kept[i];
      if (!page || !spec) continue;
      const finalAngle = normalizeRotation(spec.originalRotation + spec.addedRotation);
      page.setRotation(degrees(finalAngle));
      outDoc.addPage(page);
    }

    const saved = await outDoc.save();
    return {
      pdfBytes: new Uint8Array(saved),
      exportedPageCount: kept.length,
      error: null,
    };
  } catch (err) {
    return {
      pdfBytes: null,
      exportedPageCount: 0,
      error: formatPdfError(err),
    };
  }
}
