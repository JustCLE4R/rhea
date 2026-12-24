/**
 * The OCR engine: the only file in this tool that touches tesseract.js, `canvas` or image decoding.
 *
 * - tesseract.js is imported dynamically, so it lives in a lazy chunk and never in the eager bundle.
 * - Its worker, WASM core and language data come from this site under `/ocr/<id>/` (D36); the three
 *   paths are always set explicitly so tesseract.js can never fall back to its CDN defaults.
 * - One worker per run, created only when a page needs OCR and terminated when the run ends in any way
 *   (done, error, cancel, replaced by a newer run, unmount). Cancel therefore really stops the work.
 * - Everything slow or fragile is injected (`OcrDeps`), so the orchestration is tested without WASM.
 * - An image can be read by areas (D76): each area is cut out of the full-size image first, and the canvas
 *   limits, upscale and cleaning are then applied to the area alone. The image itself is never changed.
 */
import type Tesseract from 'tesseract.js';
import { extractPdfPageTexts, type PdfProblemKind } from '@/lib/pdf-text';
import { renderSinglePdfPage } from '@/lib/pdf-thumbnails';
import {
  MAX_AREAS,
  MIN_AREA_SIZE,
  PDF_RENDER_MAX_DIMENSION,
  applyPreprocessing,
  areaHeader,
  contrastRange,
  engineProfile,
  extractLines,
  fitArea,
  hasUsableTextLayer,
  imageHeaderProblem,
  makeOcrPageResult,
  makeTextLayerPageResult,
  normalizeCode,
  normalizeText,
  planCanvas,
  rebuildIndentation,
  shouldInvert,
  sniffImage,
  statusToStage,
  summarizeLuminance,
  type AreaRect,
  type EngineProfile,
  type ImageHeader,
  type OcrLanguage,
  type OcrMode,
  type OcrProgress,
  type OcrStage,
  type PageResult,
  type PreprocessSettings,
  type Size,
} from './logic';

/** Injected by the `rhea:ocr-assets` plugin in `vite.config.ts`: `/ocr/<hash of package versions>/`. */
declare const __OCR_BASE__: string;

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type OcrErrorCode = 'encrypted-pdf' | 'invalid-pdf' | 'decode-failed' | 'engine-failed' | 'ocr-failed';

export interface OcrError {
  code: OcrErrorCode;
  message: string;
}

export type OcrSource =
  | {
      kind: 'image';
      file: File;
      /**
       * Read only these parts of the image, in this order, one block each, instead of all of it (D76). Each is
       * cut out of the full-size image before it is prepared. Left out or empty, the whole image is read.
       */
      areas?: readonly AreaRect[];
      /** The size of the picture the areas were drawn on (the upright picture the preview shows). Defaults to the file's header size. */
      imageSize?: Size;
    }
  | { kind: 'pdf'; bytes: Uint8Array; pages: readonly number[] };

export interface OcrJob {
  source: OcrSource;
  language: OcrLanguage;
  mode: OcrMode;
  preprocess: PreprocessSettings;
  /** PDF only: OCR every page even when it already has an embedded text layer. */
  ocrEveryPage: boolean;
}

export interface OcrOutcome {
  status: 'done' | 'cancelled' | 'error';
  /** Pages (or areas, when an image was read by areas) finished before the run ended, in order. Complete when `status` is `done`. */
  pages: PageResult[];
  /** What preprocessing actually did, e.g. "inverted (light text on a dark background)". */
  notes: string[];
  error: OcrError | null;
}

export interface OcrEngine {
  /** Starts a run. A run already in progress is cancelled first. Never rejects. */
  run(job: OcrJob, onProgress: (progress: OcrProgress) => void): Promise<OcrOutcome>;
  /** Stops the current run, if any: the worker is terminated and `run` resolves as `cancelled`. */
  cancel(): void;
  /** Same as `cancel`; call it when the component unmounts. The engine stays usable afterwards. */
  dispose(): void;
}

type TesseractApi = Pick<typeof Tesseract, 'createWorker' | 'OEM'>;
type TesseractWorker = Awaited<ReturnType<TesseractApi['createWorker']>>;

export interface PreparedImage {
  blob: Blob;
  notes: string[];
}

export interface PdfPageImage {
  blob: Blob | null;
  cancelled: boolean;
  error: string | null;
}

export interface OcrDeps {
  loadTesseract: () => Promise<TesseractApi>;
  /** Reads the format and size from an image's first bytes, without decoding it. */
  inspectImage: (file: File) => Promise<ImageHeader | null>;
  /**
   * Decodes, scales and cleans an image, and returns it as a PNG. With an `area`, only that rectangle of the
   * full-size image is used, and `header` is the area's size, not the image's (D76), so the canvas limits and
   * the upscale are worked out for the area.
   */
  prepareImage: (input: Blob, header: ImageHeader | null, settings: PreprocessSettings, area?: AreaRect) => Promise<PreparedImage>;
  renderPdfPage: (bytes: Uint8Array, pageNumber: number, signal: AbortSignal) => Promise<PdfPageImage>;
  readTextLayers: typeof extractPdfPageTexts;
  paths: () => OcrPaths;
}

// ---------------------------------------------------------------------------------------------
// Asset paths (never the CDN)
// ---------------------------------------------------------------------------------------------

export interface OcrPaths {
  workerPath: string;
  corePath: string;
  langPath: string;
  /** IndexedDB key prefix for downloaded language data; versioned, so upgrades never read stale data. */
  cachePath: string;
}

export function ocrBase(): string {
  return typeof __OCR_BASE__ === 'string' ? __OCR_BASE__ : '/ocr/dev/';
}

/** Absolute same-origin URLs for the worker, the WASM core directory and the language data directory. */
export function assetPaths(base: string = ocrBase(), origin: string = window.location.href): OcrPaths {
  const root = base.endsWith('/') ? base : `${base}/`;
  const url = (path: string) => new URL(path, origin).href;
  return {
    workerPath: url(`${root}worker.min.js`),
    corePath: url(`${root}core`),
    langPath: url(`${root}lang`),
    cachePath: root,
  };
}

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

class OcrFailure extends Error {
  code: OcrErrorCode;
  constructor(code: OcrErrorCode, message: string) {
    super(message);
    this.name = 'OcrFailure';
    this.code = code;
  }
}

const abortError = () => new DOMException('Cancelled', 'AbortError');
const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/**
 * Rejects as soon as `signal` aborts. Needed because a terminated tesseract.js worker never settles
 * its pending promises: without this, a cancelled run would wait forever.
 */
export function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function reasonOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : '';
}

const pdfProblemCode: Record<PdfProblemKind, OcrErrorCode> = {
  encrypted: 'encrypted-pdf',
  invalid: 'invalid-pdf',
  failed: 'invalid-pdf',
};

// ---------------------------------------------------------------------------------------------
// Real implementations of the injected parts
// ---------------------------------------------------------------------------------------------

async function loadTesseract(): Promise<TesseractApi> {
  const loaded = (await import('tesseract.js')) as unknown as Partial<TesseractApi> & { default?: Partial<TesseractApi> };
  // tesseract.js is CommonJS: depending on the bundler the API is on the namespace or on `default`.
  const api = typeof loaded.createWorker === 'function' ? loaded : loaded.default;
  if (!api || typeof api.createWorker !== 'function' || !api.OEM) throw new Error('tesseract.js did not load as expected');
  return api as TesseractApi;
}

export async function inspectImage(file: File): Promise<ImageHeader | null> {
  // Frame headers can sit behind a few large metadata segments, so read generously, but not the whole file.
  return sniffImage(new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer()));
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The prepared image could not be encoded.'))), 'image/png');
  });
}

export async function prepareImage(input: Blob, header: ImageHeader | null, settings: PreprocessSettings, area?: AreaRect): Promise<PreparedImage> {
  // With the header size known, decode straight to the working size instead of at full resolution first.
  // An area is different (D76): it is cut from the picture at its full size, so the picture is decoded whole
  // and the rectangle is taken while it is drawn below, and `header` is the area's own size, so the canvas
  // limits and the upscale are worked out for the area. The crop form of createImageBitmap is not used: for a
  // JPEG turned by its EXIF orientation (a portrait phone photo) Chrome takes the rectangle from the wrong
  // place, while the whole decode is always upright, the same picture the preview shows and the area was drawn on.
  const early = header ? planCanvas(header.width, header.height, settings.upscale) : null;
  const resize = early && !area ? ({ resizeWidth: early.width, resizeHeight: early.height, resizeQuality: 'high' } as const) : undefined;
  const bitmap = await createImageBitmap(input, resize);
  const canvas = document.createElement('canvas');
  try {
    if (area && (area.x >= bitmap.width || area.y >= bitmap.height)) throw new Error('The area lies outside the image.');
    const plan = early ?? planCanvas(area ? area.width : bitmap.width, area ? area.height : bitmap.height, settings.upscale);
    if (!plan) throw new Error('The image has no size.');
    canvas.width = plan.width;
    canvas.height = plan.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('This browser cannot create a drawing canvas.');
    // Transparent PNGs would otherwise turn black when flattened; screenshots are on white.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, plan.width, plan.height);
    context.imageSmoothingQuality = 'high';
    if (area) context.drawImage(bitmap, area.x, area.y, area.width, area.height, 0, 0, plan.width, plan.height);
    else context.drawImage(bitmap, 0, 0, plan.width, plan.height);

    const notes: string[] = [];
    if (plan.factor > 1.01) notes.push(`enlarged ${Number(plan.factor.toFixed(2))}×`);
    if (plan.factor < 0.99) notes.push('scaled down to fit the size limit');

    const pixels = context.getImageData(0, 0, plan.width, plan.height);
    const summary = summarizeLuminance(pixels.data);
    const invert = shouldInvert(summary, settings.invert);
    const contrast = settings.contrast ? contrastRange(summary, invert) : null;
    if (invert) notes.push('inverted (light text on a dark background)');
    if (contrast) notes.push('contrast stretched');
    if (settings.grayscale || invert || contrast) {
      applyPreprocessing(pixels.data, { grayscale: settings.grayscale, invert, contrast });
      context.putImageData(pixels, 0, 0);
    }
    return { blob: await canvasToPng(canvas), notes };
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function renderPdfPage(bytes: Uint8Array, pageNumber: number, signal: AbortSignal): Promise<PdfPageImage> {
  const rendered = await renderSinglePdfPage(bytes, pageNumber, { maxDimensionPx: PDF_RENDER_MAX_DIMENSION, signal });
  if (rendered.cancelled) return { blob: null, cancelled: true, error: null };
  if (rendered.error || !rendered.preview) return { blob: null, cancelled: false, error: rendered.error ?? 'The page could not be rendered.' };
  const url = rendered.preview.objectUrl;
  try {
    return { blob: await (await fetch(url)).blob(), cancelled: false, error: null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const defaultDeps: OcrDeps = {
  loadTesseract,
  inspectImage,
  prepareImage,
  renderPdfPage,
  readTextLayers: extractPdfPageTexts,
  paths: () => assetPaths(),
};

// ---------------------------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------------------------

interface ActiveRun {
  controller: AbortController;
  worker: TesseractWorker | null;
}

export function createOcrEngine(overrides: Partial<OcrDeps> = {}): OcrEngine {
  const deps: OcrDeps = { ...defaultDeps, ...overrides };
  let active: ActiveRun | null = null;

  /** Aborts a run and terminates its worker. Safe to call more than once. */
  function stop(run: ActiveRun): void {
    run.controller.abort();
    const worker = run.worker;
    run.worker = null;
    if (worker) void worker.terminate().catch(() => undefined);
  }

  async function execute(run: ActiveRun, job: OcrJob, onProgress: (progress: OcrProgress) => void, pages: PageResult[], notes: Set<string>): Promise<void> {
    const { signal } = run.controller;
    const profile: EngineProfile = engineProfile(job.language, job.mode);
    const normalize = job.mode === 'code' ? normalizeCode : normalizeText;
    const position: Pick<OcrProgress, 'pageIndex' | 'pageCount' | 'pageNumber' | 'unit'> = { pageIndex: 1, pageCount: 1, pageNumber: null };
    const emit = (stage: OcrStage, fraction: number | null) => onProgress({ stage, fraction, ...position });

    /** The worker is created on first use: a PDF whose pages all have text never needs one. */
    async function ensureWorker(): Promise<TesseractWorker> {
      if (run.worker) return run.worker;
      emit('engine', 0);
      let creating: Promise<TesseractWorker>;
      try {
        const api = await abortable(deps.loadTesseract(), signal);
        const paths = deps.paths();
        creating = api.createWorker(profile.languages, api.OEM.LSTM_ONLY, {
          ...paths,
          // A blob: worker would inherit the page's CSP, which forbids WASM. Load it from its own URL.
          workerBlobURL: false,
          gzip: true,
          logger: (message) => {
            const stage = statusToStage(message.status);
            if (stage) emit(stage, Number.isFinite(message.progress) ? message.progress : null);
          },
        }, profile.initConfig);
      } catch (error) {
        if (isAbort(error)) throw error;
        throw new OcrFailure('engine-failed', engineMessage(reasonOf(error)));
      }
      // If the run is cancelled while the worker is still starting, it must not be left running.
      creating.then(
        (worker) => {
          if (signal.aborted && run.worker !== worker) void worker.terminate().catch(() => undefined);
        },
        () => undefined,
      );
      try {
        const worker = await abortable(creating, signal);
        run.worker = worker;
        await abortable(worker.setParameters(profile.parameters), signal);
        return worker;
      } catch (error) {
        if (isAbort(error)) throw error;
        throw new OcrFailure('engine-failed', engineMessage(reasonOf(error)));
      }
    }

    /**
     * Reads one block of text: a whole image, a PDF page, or (with `area`) one area of an image, whose number
     * is `pageNumber`. With an area, `header` is the area's size and the area is cut out of `input` first.
     */
    async function recognize(pageNumber: number, input: Blob, header: ImageHeader | null, area?: AreaRect): Promise<PageResult> {
      emit('preparing', 0);
      let prepared: PreparedImage;
      try {
        prepared = await abortable(area ? deps.prepareImage(input, header, job.preprocess, area) : deps.prepareImage(input, header, job.preprocess), signal);
      } catch (error) {
        if (isAbort(error)) throw error;
        throw new OcrFailure(
          'decode-failed',
          `${area ? `Area ${pageNumber}` : 'The image'} could not be prepared for reading${reasonOf(error) ? ` (${reasonOf(error)})` : ''}.`,
        );
      }
      for (const note of prepared.notes) notes.add(note);
      const worker = await ensureWorker();
      emit('recognizing', 0);
      try {
        const result = await abortable(worker.recognize(prepared.blob, {}, { text: true, blocks: true }), signal);
        const lines = extractLines(result.data.blocks);
        const raw =
          job.mode === 'code' && lines.length > 0 ? rebuildIndentation(lines, { blankLines: true }).join('\n') : result.data.text;
        return makeOcrPageResult(pageNumber, normalize(raw), lines);
      } catch (error) {
        if (isAbort(error)) throw error;
        throw new OcrFailure('ocr-failed', `Text recognition failed${reasonOf(error) ? ` (${reasonOf(error)})` : ''}. Try again.`);
      }
    }

    if (job.source.kind === 'image') {
      const { file, areas = [], imageSize } = job.source;
      if (areas.length > MAX_AREAS) throw new OcrFailure('decode-failed', `At most ${MAX_AREAS} areas can be read at a time, and this run has ${areas.length}.`);
      if (areas.length > 0) {
        position.pageCount = areas.length;
        position.unit = 'area';
      }
      emit('preparing', 0);
      let header: ImageHeader | null;
      try {
        header = await abortable(deps.inspectImage(file), signal);
      } catch (error) {
        if (isAbort(error)) throw error;
        header = null;
      }
      const problem = imageHeaderProblem(header, file.name);
      if (problem) throw new OcrFailure('decode-failed', problem);
      if (areas.length === 0) {
        pages.push(await recognize(1, file, header));
        return;
      }

      // Every area is checked against the picture before any work starts, so a bad one stops the run at once.
      const bounds = imageSize ?? header;
      const cuts: AreaRect[] = [];
      for (const [index, area] of areas.entries()) {
        const cut = bounds ? fitArea(area, bounds) : null;
        if (!cut) throw new OcrFailure('decode-failed', `Area ${index + 1} is outside the image or smaller than ${MIN_AREA_SIZE} × ${MIN_AREA_SIZE} pixels. Draw it again.`);
        cuts.push(cut);
      }
      // One block per area, in the order given. A block is kept as soon as it is read, so a cancel or an error keeps the blocks before it.
      for (const [index, cut] of cuts.entries()) {
        if (signal.aborted) throw abortError();
        position.pageIndex = index + 1;
        pages.push(await recognize(index + 1, file, areaHeader(header, cut), cut));
      }
      return;
    }

    const { bytes, pages: wanted } = job.source;
    position.pageCount = wanted.length;
    const layers = new Map<number, string>();
    if (!job.ocrEveryPage) {
      emit('text-layer', 0);
      const read = await abortable(deps.readTextLayers({ pdfBytes: bytes, pageNumbers: wanted, signal }), signal);
      if (read.cancelled || signal.aborted) throw abortError();
      if (read.problem) throw new OcrFailure(pdfProblemCode[read.problem.kind], read.problem.message);
      for (const page of read.pages) if (hasUsableTextLayer(page.text)) layers.set(page.pageNumber, page.text);
      emit('text-layer', 1);
    }

    for (const [index, pageNumber] of wanted.entries()) {
      if (signal.aborted) throw abortError();
      position.pageIndex = index + 1;
      position.pageNumber = pageNumber;
      const layer = layers.get(pageNumber);
      if (layer !== undefined) {
        pages.push(makeTextLayerPageResult(pageNumber, normalize(layer)));
        continue;
      }
      emit('rendering', 0);
      const rendered = await abortable(deps.renderPdfPage(bytes, pageNumber, signal), signal);
      if (rendered.cancelled) throw abortError();
      if (!rendered.blob) {
        if (/password/i.test(rendered.error ?? '')) throw new OcrFailure('encrypted-pdf', 'This PDF is password-protected. Remove the password, then open it again.');
        throw new OcrFailure('decode-failed', `Page ${pageNumber} could not be rendered${rendered.error ? ` (${rendered.error})` : ''}.`);
      }
      pages.push(await recognize(pageNumber, rendered.blob, null));
    }
  }

  return {
    async run(job, onProgress) {
      if (active) stop(active); // a newer run replaces the one in progress
      const run: ActiveRun = { controller: new AbortController(), worker: null };
      active = run;
      const pages: PageResult[] = [];
      const notes = new Set<string>();
      try {
        await execute(run, job, onProgress, pages, notes);
        return { status: 'done', pages, notes: [...notes], error: null };
      } catch (error) {
        if (run.controller.signal.aborted || isAbort(error)) return { status: 'cancelled', pages, notes: [...notes], error: null };
        const failure =
          error instanceof OcrFailure
            ? { code: error.code, message: error.message }
            : { code: 'ocr-failed' as const, message: `Something went wrong while reading the text${reasonOf(error) ? ` (${reasonOf(error)})` : ''}.` };
        return { status: 'error', pages, notes: [...notes], error: failure };
      } finally {
        if (active === run) active = null;
        stop(run);
      }
    },
    cancel() {
      if (active) stop(active);
    },
    dispose() {
      if (active) stop(active);
    },
  };
}

function engineMessage(reason: string): string {
  return `The OCR engine could not be loaded${reason ? ` (${reason})` : ''}. Reload the page and try again; nothing has left your device.`;
}
