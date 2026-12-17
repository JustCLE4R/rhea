/**
 * "Pages as images" mode: render every page with the bundled pdf.js, store it as a JPEG and
 * rebuild the PDF from those pages. Page sizes are unchanged; text is no longer text.
 */
import { getPdfJs } from '@/lib/pdf-thumbnails';
import {
  checkInputFile,
  checkPagesAsImagesLimit,
  describeLoadError,
  planPageRender,
  type QualitySettings,
} from './logic';

export interface PagesAsImagesOptions {
  settings: QualitySettings;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  yieldToUi?: () => Promise<void>;
}

export interface PagesAsImagesOutcome {
  bytes: Uint8Array<ArrayBuffer> | null;
  cancelled: boolean;
  error: string | null;
  pageCount: number;
  /** Pages that had to be rendered below the wanted dpi to stay under the pixel caps. */
  reducedPages: number;
}

const EMPTY: PagesAsImagesOutcome = {
  bytes: null,
  cancelled: false,
  error: null,
  pageCount: 0,
  reducedPages: 0,
};

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return resolve(null);
        void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
      },
      'image/jpeg',
      quality,
    );
  });
}

export async function compressPagesAsImages(
  input: Uint8Array,
  name: string,
  options: PagesAsImagesOptions,
): Promise<PagesAsImagesOutcome> {
  const inputError = checkInputFile(name, input);
  if (inputError) return { ...EMPTY, error: inputError };
  if (options.signal?.aborted) return { ...EMPTY, cancelled: true };
  const yieldToUi = options.yieldToUi ?? defaultYield;

  const [{ PDFDocument }, pdfjs] = await Promise.all([import('pdf-lib'), getPdfJs()]);

  // pdf-lib first: it says "encrypted" and "damaged" in the same words as Keep text.
  try {
    await PDFDocument.load(input, { updateMetadata: false });
  } catch (err) {
    return { ...EMPTY, error: describeLoadError(err, name) };
  }

  const task = pdfjs.getDocument({ data: input.slice(), useSystemFonts: true });
  const onAbort = () => void task.destroy();
  options.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    let pdf;
    try {
      pdf = await task.promise;
    } catch (err) {
      if (options.signal?.aborted) return { ...EMPTY, cancelled: true };
      return { ...EMPTY, error: describeLoadError(err, name) };
    }

    const pageCount = pdf.numPages;
    const limitError = checkPagesAsImagesLimit(pageCount);
    if (limitError) return { ...EMPTY, pageCount, error: limitError };

    const out = await PDFDocument.create({ updateMetadata: false });
    let reducedPages = 0;
    options.onProgress?.(0, pageCount);

    for (let n = 1; n <= pageCount; n++) {
      if (options.signal?.aborted) return { ...EMPTY, cancelled: true, pageCount };

      const page = await pdf.getPage(n);
      const unit = page.getViewport({ scale: 1 });
      const plan = planPageRender(unit.width, unit.height, options.settings.dpi);
      if (plan.reducedToDpi !== null) reducedPages += 1;
      const viewport = page.getViewport({ scale: plan.scale });

      const canvas = document.createElement('canvas');
      canvas.width = plan.widthPx;
      canvas.height = plan.heightPx;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) {
        page.cleanup();
        return { ...EMPTY, pageCount, error: 'This browser has no 2D canvas to draw pages with.' };
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const render = page.render({ canvas, viewport });
      const cancelRender = () => render.cancel();
      options.signal?.addEventListener('abort', cancelRender, { once: true });
      try {
        await render.promise;
      } catch (err) {
        if (options.signal?.aborted) {
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
          return { ...EMPTY, cancelled: true, pageCount };
        }
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
        return {
          ...EMPTY,
          pageCount,
          error: `Page ${n} could not be drawn: ${err instanceof Error ? err.message : 'unknown error'}.`,
        };
      } finally {
        options.signal?.removeEventListener('abort', cancelRender);
      }

      const jpeg = await canvasToJpeg(canvas, options.settings.quality / 100);
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
      if (!jpeg) {
        return { ...EMPTY, pageCount, error: `Page ${n} could not be saved as a JPEG.` };
      }

      const image = await out.embedJpg(jpeg);
      // The new page has the old page's size in points, whatever its /Rotate was.
      const target = out.addPage([unit.width, unit.height]);
      target.drawImage(image, { x: 0, y: 0, width: unit.width, height: unit.height });

      options.onProgress?.(n, pageCount);
      await yieldToUi();
    }

    if (options.signal?.aborted) return { ...EMPTY, cancelled: true, pageCount };

    const saved = await out.save({ useObjectStreams: true });
    return {
      bytes: new Uint8Array(saved),
      cancelled: false,
      error: null,
      pageCount,
      reducedPages,
    };
  } finally {
    options.signal?.removeEventListener('abort', onAbort);
    void task.destroy();
  }
}
