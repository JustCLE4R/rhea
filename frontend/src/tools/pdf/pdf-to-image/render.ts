/**
 * Browser-only PDF page rasterizer using dynamically imported `pdfjs-dist`
 * and a locally bundled Vite Web Worker (zero external CDN requests).
 */
import {
  formatRenderedImageFilename,
  hasPdfMagicBytes,
  type ImageOutputFormat,
} from './logic';

export interface RenderedPageImage {
  pageNumber: number;
  fileName: string;
  width: number;
  height: number;
  blob: Blob;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface RenderPdfOptions {
  pdfBytes: Uint8Array;
  pdfFileName: string;
  pages: readonly number[];
  format: ImageOutputFormat;
  /** 0.1–1.0 for JPEG (ignored for PNG). */
  jpegQuality: number;
  scale: number;
  signal: AbortSignal;
  onProgress?: (completed: number, total: number, currentPage: number) => void;
}

export interface RenderPdfOutcome {
  images: RenderedPageImage[];
  cancelled: boolean;
  error: string | null;
}

let workerConfigured = false;

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas failed to encode image blob.'));
      },
      mimeType,
      quality,
    );
  });
}

export async function renderPdfPagesToImages(
  opts: RenderPdfOptions,
): Promise<RenderPdfOutcome> {
  if (!hasPdfMagicBytes(opts.pdfBytes)) {
    return {
      images: [],
      cancelled: false,
      error: 'Missing "%PDF-" file header — not a valid PDF document.',
    };
  }
  if (opts.pages.length === 0) {
    return { images: [], cancelled: false, error: 'Select at least one page to render.' };
  }

  const pdfjs = await import('pdfjs-dist');
  if (!workerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url,
    ).toString();
    workerConfigured = true;
  }

  // Slice bytes so transferring the ArrayBuffer to the PDF.js worker never detaches caller memory
  const loadingTask = pdfjs.getDocument({
    data: opts.pdfBytes.slice(),
    useSystemFonts: true,
  });

  const onAbort = () => {
    void loadingTask.destroy();
  };
  opts.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const pdfDoc = await loadingTask.promise;
    const totalPagesInDoc = pdfDoc.numPages;
    const mimeType = opts.format === 'png' ? 'image/png' : 'image/jpeg';
    const qualityArg = opts.format === 'jpeg' ? opts.jpegQuality : undefined;
    const rendered: RenderedPageImage[] = [];

    try {
      for (let i = 0; i < opts.pages.length; i++) {
        if (opts.signal.aborted) {
          return { images: rendered, cancelled: true, error: null };
        }
        const pageNum = opts.pages[i];
        if (pageNum === undefined) continue;

        opts.onProgress?.(i, opts.pages.length, pageNum);

        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: opts.scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));

        const ctx = canvas.getContext('2d', { alpha: opts.format === 'png' });
        if (!ctx) {
          return {
            images: [],
            cancelled: false,
            error: 'Browser 2D Canvas context is unavailable.',
          };
        }

        if (opts.format === 'jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        const renderTask = page.render({ canvas, viewport });
        const cancelRender = () => renderTask.cancel();
        opts.signal.addEventListener('abort', cancelRender, { once: true });

        try {
          await renderTask.promise;
        } finally {
          opts.signal.removeEventListener('abort', cancelRender);
        }

        if (opts.signal.aborted) {
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
          return { images: rendered, cancelled: true, error: null };
        }

        const width = canvas.width;
        const height = canvas.height;
        const blob = await canvasToBlob(canvas, mimeType, qualityArg);
        const bytes = new Uint8Array(await blob.arrayBuffer());

        // Release backing GPU/RAM surface immediately
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();

        rendered.push({
          pageNumber: pageNum,
          fileName: formatRenderedImageFilename(
            opts.pdfFileName,
            pageNum,
            totalPagesInDoc,
            opts.format,
          ),
          width,
          height,
          blob,
          bytes,
        });
      }

      return { images: rendered, cancelled: false, error: null };
    } finally {
      await loadingTask.destroy();
    }
  } catch (err) {
    if (opts.signal.aborted) {
      return { images: [], cancelled: true, error: null };
    }
    const raw = err instanceof Error ? err.message : String(err);
    if (/password|encrypt/i.test(raw)) {
      return {
        images: [],
        cancelled: false,
        error: 'This PDF is password-protected. Decrypt it before converting pages to images.',
      };
    }
    return {
      images: [],
      cancelled: false,
      error: `Failed to render PDF pages: ${raw}`,
    };
  } finally {
    opts.signal.removeEventListener('abort', onAbort);
  }
}
