/**
 * Shared browser-only PDF page preview & thumbnail renderer.
 *
 * Dynamically imports `pdfjs-dist` on demand and configures its locally bundled
 * Vite Web Worker (`pdf.worker.min.mjs`) — zero eager bundle cost and zero
 * external CDN requests.
 */

export const DEFAULT_THUMBNAIL_MAX_PAGES = 60;

export interface PdfPagePreview {
  /** 1-based page number in the source PDF. */
  pageNumber: number;
  /** Intrinsic unscaled PDF page width in points (after intrinsic PDF rotation). */
  widthPt: number;
  /** Intrinsic unscaled PDF page height in points (after intrinsic PDF rotation). */
  heightPt: number;
  /** Object URL (`blob:...`) pointing to the rendered preview image. Caller must revoke on cleanup. */
  objectUrl: string;
}

export interface RenderPdfThumbnailsOptions {
  pdfBytes: Uint8Array;
  /** Optional explicit 1-based page numbers to render. Defaults to `1..min(numPages, maxPages)`. */
  pageNumbers?: readonly number[];
  /** Cap when `pageNumbers` is omitted so huge PDFs never block the tab. Defaults to 60. */
  maxPages?: number;
  /** Target maximum pixel width/height of each rendered thumbnail. Defaults to 280. */
  maxDimensionPx?: number;
  signal?: AbortSignal;
  /** Progressive callback invoked as each page thumbnail finishes rendering. */
  onPageRendered?: (preview: PdfPagePreview) => void;
}

export interface RenderPdfThumbnailsOutcome {
  previews: PdfPagePreview[];
  totalPages: number;
  cancelled: boolean;
  error: string | null;
}

let workerInitialized = false;

/**
 * Pure scale helper exported for unit testing.
 * Computes a crisp render scale bounded to `[0.2, 2.5]` so thumbnails fit `maxDimensionPx`.
 */
export function computePreviewScale(
  widthPt: number,
  heightPt: number,
  maxDimensionPx = 280,
): number {
  const longestSide = Math.max(1, widthPt, heightPt);
  const raw = maxDimensionPx / longestSide;
  return Math.min(2.5, Math.max(0.2, raw));
}

export function revokePreviewUrls(urls: Iterable<string>): void {
  for (const url of urls) {
    if (url) URL.revokeObjectURL(url);
  }
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = 0.84): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode PDF page preview blob.'));
      },
      'image/jpeg',
      quality,
    );
  });
}

/** Loads `pdfjs-dist` on demand and points it at the locally bundled worker (once per page load). */
export async function getPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  if (!workerInitialized) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url,
    ).toString();
    workerInitialized = true;
  }
  return pdfjs;
}

export async function renderPdfThumbnails(
  opts: RenderPdfThumbnailsOptions,
): Promise<RenderPdfThumbnailsOutcome> {
  const maxDimensionPx = opts.maxDimensionPx ?? 280;
  const maxPages = opts.maxPages ?? DEFAULT_THUMBNAIL_MAX_PAGES;

  if (opts.pdfBytes.byteLength < 5) {
    return { previews: [], totalPages: 0, cancelled: false, error: 'Invalid PDF data.' };
  }
  if (opts.signal?.aborted) {
    return { previews: [], totalPages: 0, cancelled: true, error: null };
  }

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: opts.pdfBytes.slice(),
    useSystemFonts: true,
  });

  const onAbort = () => {
    void loadingTask.destroy();
  };
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  const previews: PdfPagePreview[] = [];

  try {
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;

    const targetPages: number[] = opts.pageNumbers
      ? opts.pageNumbers.filter((p) => Number.isInteger(p) && p >= 1 && p <= totalPages)
      : Array.from({ length: Math.min(totalPages, maxPages) }, (_, i) => i + 1);

    try {
      for (const pageNum of targetPages) {
        if (opts.signal?.aborted) {
          return { previews, totalPages, cancelled: true, error: null };
        }

        const page = await pdfDoc.getPage(pageNum);
        const unitViewport = page.getViewport({ scale: 1 });
        const scale = computePreviewScale(unitViewport.width, unitViewport.height, maxDimensionPx);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) {
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
          return {
            previews,
            totalPages,
            cancelled: false,
            error: 'Browser 2D Canvas is unavailable for PDF preview.',
          };
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const renderTask = page.render({ canvas, viewport });
        const cancelPage = () => renderTask.cancel();
        opts.signal?.addEventListener('abort', cancelPage, { once: true });

        try {
          await renderTask.promise;
        } finally {
          opts.signal?.removeEventListener('abort', cancelPage);
        }

        if (opts.signal?.aborted) {
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
          return { previews, totalPages, cancelled: true, error: null };
        }

        const blob = await canvasToJpegBlob(canvas, maxDimensionPx > 400 ? 0.88 : 0.82);
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();

        const item: PdfPagePreview = {
          pageNumber: pageNum,
          widthPt: Math.round(unitViewport.width),
          heightPt: Math.round(unitViewport.height),
          objectUrl: URL.createObjectURL(blob),
        };
        previews.push(item);
        opts.onPageRendered?.(item);
      }

      return { previews, totalPages, cancelled: false, error: null };
    } finally {
      await loadingTask.destroy();
    }
  } catch (err) {
    if (opts.signal?.aborted) {
      return { previews, totalPages: 0, cancelled: true, error: null };
    }
    const raw = err instanceof Error ? err.message : String(err);
    return {
      previews,
      totalPages: 0,
      cancelled: false,
      error: `Preview unavailable: ${raw}`,
    };
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

export async function renderSinglePdfPage(
  pdfBytes: Uint8Array,
  pageNumber: number,
  options: { maxDimensionPx?: number; signal?: AbortSignal } = {},
): Promise<{ preview: PdfPagePreview | null; totalPages: number; cancelled: boolean; error: string | null }> {
  const res = await renderPdfThumbnails({
    pdfBytes,
    pageNumbers: [pageNumber],
    maxDimensionPx: options.maxDimensionPx ?? 640,
    ...(options.signal ? { signal: options.signal } : {}),
  });
  return {
    preview: res.previews[0] ?? null,
    totalPages: res.totalPages,
    cancelled: res.cancelled,
    error: res.error,
  };
}
