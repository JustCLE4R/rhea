import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREPROCESS, type ImageHeader, type OcrProgress } from './logic';
import { abortable, assetPaths, createOcrEngine, ocrBase, type OcrDeps, type OcrJob } from './ocr';

// The real engine is never loaded in tests: tesseract.js, canvas and pdf.js are all stand-ins.
const tesseract = vi.hoisted(() => ({ createWorker: vi.fn() }));
// Shaped like a CommonJS package after bundler interop: a namespace with only `default` (the named
// export is declared but empty, because vitest throws when a mocked module lacks a key entirely).
vi.mock('tesseract.js', () => ({ createWorker: undefined, default: { createWorker: tesseract.createWorker, OEM: { LSTM_ONLY: 1 } } }));

type Api = Awaited<ReturnType<OcrDeps['loadTesseract']>>;
type CreateWorkerOptions = { logger: (message: { status: string; progress: number }) => void } & Record<string, unknown>;

const PAGE_HEADER: ImageHeader = { format: 'png', width: 800, height: 600 };
const PDF_BYTES = new TextEncoder().encode('%PDF-1.7 fake');
const PATHS = assetPaths('/ocr/abc123/', 'http://localhost:5173/tools/ocr');

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const never = () => new Promise<never>(() => undefined);

/** A raw Tesseract line: `cw` pixels per character from `left`, on `baseline`. */
function rawLine(text: string, left: number, baseline: number, cw = 10) {
  const words: { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }[] = [];
  let column = 0;
  for (const part of text.split(' ')) {
    if (part !== '') {
      words.push({ text: part, confidence: 90, bbox: { x0: left + column * cw, y0: baseline - 20, x1: left + (column + part.length) * cw, y1: baseline } });
    }
    column += part.length + 1;
  }
  return {
    text,
    bbox: { x0: left, y0: baseline - 20, x1: left + text.length * cw, y1: baseline },
    baseline: { x0: left, y0: baseline, x1: left + text.length * cw, y1: baseline },
    words,
  };
}

const blocksOf = (...lines: ReturnType<typeof rawLine>[]) => [{ paragraphs: [{ lines }] }];

function makeWorker(recognize?: () => Promise<unknown>) {
  return {
    setParameters: vi.fn(() => Promise.resolve({})),
    recognize: vi.fn(recognize ?? (() => Promise.resolve({ data: { text: 'hello world', blocks: blocksOf(rawLine('hello world', 0, 20)) } }))),
    terminate: vi.fn(() => Promise.resolve()),
  };
}

type FakeWorker = ReturnType<typeof makeWorker>;

function setup(overrides: Partial<OcrDeps> = {}, workers: FakeWorker[] = [makeWorker()]) {
  const queue = [...workers];
  const created: FakeWorker[] = [];
  const createWorker = vi.fn((..._args: unknown[]) => {
    const worker = queue.shift() ?? makeWorker();
    created.push(worker);
    return Promise.resolve(worker);
  });
  const deps: Partial<OcrDeps> = {
    loadTesseract: () => Promise.resolve({ createWorker, OEM: { LSTM_ONLY: 1 } } as unknown as Api),
    inspectImage: () => Promise.resolve(PAGE_HEADER),
    prepareImage: () => Promise.resolve({ blob: new Blob(['png']), notes: ['enlarged 2.5×'] }),
    renderPdfPage: () => Promise.resolve({ blob: new Blob(['jpg']), cancelled: false, error: null }),
    readTextLayers: () => Promise.resolve({ pages: [], totalPages: 0, cancelled: false, problem: null }),
    paths: () => PATHS,
    ...overrides,
  };
  return { engine: createOcrEngine(deps), createWorker, created, deps };
}

const imageJob = (partial: Partial<OcrJob> = {}): OcrJob => ({
  source: { kind: 'image', file: new File(['x'], 'shot.png', { type: 'image/png' }) },
  language: 'eng',
  mode: 'text',
  preprocess: DEFAULT_PREPROCESS,
  ocrEveryPage: false,
  ...partial,
});

const pdfJob = (pages: number[], partial: Partial<OcrJob> = {}): OcrJob => ({
  source: { kind: 'pdf', bytes: PDF_BYTES, pages },
  language: 'eng',
  mode: 'text',
  preprocess: DEFAULT_PREPROCESS,
  ocrEveryPage: false,
  ...partial,
});

const noProgress = () => undefined;
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  tesseract.createWorker.mockReset();
});

// ---------------------------------------------------------------------------------------------

describe('assetPaths', () => {
  it('builds absolute same-origin URLs for the worker, core and language data', () => {
    expect(assetPaths('/ocr/abc123/', 'http://localhost:5173/tools/ocr')).toEqual({
      workerPath: 'http://localhost:5173/ocr/abc123/worker.min.js',
      corePath: 'http://localhost:5173/ocr/abc123/core',
      langPath: 'http://localhost:5173/ocr/abc123/lang',
      cachePath: '/ocr/abc123/',
    });
  });

  it('accepts a base without a trailing slash and never points at a CDN', () => {
    const paths = assetPaths('/ocr/xyz', 'https://tools.example.dev/tools/ocr');
    expect(paths.workerPath).toBe('https://tools.example.dev/ocr/xyz/worker.min.js');
    for (const url of [paths.workerPath, paths.corePath, paths.langPath]) {
      expect(new URL(url).origin).toBe('https://tools.example.dev');
      expect(url).not.toMatch(/jsdelivr|unpkg|cdn/i);
    }
  });

  it('uses the injected base, falling back to a dev path when none is injected', () => {
    expect(ocrBase()).toMatch(/^\/ocr\/[\w-]+\/$/);
  });
});

describe('abortable', () => {
  it('passes a result through', async () => {
    await expect(abortable(Promise.resolve(7), new AbortController().signal)).resolves.toBe(7);
  });

  it('rejects at once when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(abortable(Promise.resolve(7), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects when aborted while the promise never settles', async () => {
    const controller = new AbortController();
    const pending = abortable(never(), controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('passes a rejection through, turning strings into errors', async () => {
    const signal = new AbortController().signal;
    await expect(abortable(Promise.reject(new Error('boom')), signal)).rejects.toThrow('boom');
    await expect(abortable(Promise.reject('plain'), signal)).rejects.toThrow('plain');
  });
});

describe('an image run', () => {
  it('creates a self-hosted LSTM worker with explicit paths and no blob: worker', async () => {
    const { engine, createWorker } = setup();
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.status).toBe('done');
    expect(createWorker).toHaveBeenCalledTimes(1);
    const [languages, oem, options, config] = createWorker.mock.calls[0] as [string, number, CreateWorkerOptions, Record<string, string>];
    expect(languages).toBe('eng');
    expect(oem).toBe(1);
    expect(options).toMatchObject({ ...PATHS, workerBlobURL: false, gzip: true });
    expect(options.workerPath).toBe('http://localhost:5173/ocr/abc123/worker.min.js');
    expect(config).toEqual({});
  });

  it('returns the recognised text with counts, and the preprocessing notes', async () => {
    const { engine } = setup();
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.pages).toEqual([{ pageNumber: 1, source: 'ocr', text: 'hello world', words: 2, lines: 1, confidence: 90 }]);
    expect(outcome.notes).toEqual(['enlarged 2.5×']);
    expect(outcome.error).toBeNull();
  });

  it('asks Tesseract for the text and the word boxes', async () => {
    const { engine, created } = setup();
    await engine.run(imageJob(), noProgress);
    expect(created[0]?.recognize).toHaveBeenCalledWith(expect.any(Blob), {}, { text: true, blocks: true });
  });

  it('uses automatic page segmentation and keeps dictionaries in text mode', async () => {
    const { engine, created, createWorker } = setup();
    await engine.run(imageJob({ mode: 'text', language: 'eng+ind' }), noProgress);
    expect(created[0]?.setParameters).toHaveBeenCalledWith({ tessedit_pageseg_mode: '3', preserve_interword_spaces: '0' });
    expect((createWorker.mock.calls[0] ?? [])[0]).toBe('eng+ind');
  });

  it('in code mode: one block, spaces kept, dictionaries off, and indentation rebuilt', async () => {
    const code = makeWorker(() =>
      Promise.resolve({
        data: {
          text: 'def f():\nreturn “x”  ',
          blocks: blocksOf(rawLine('def f():', 100, 20), rawLine('return “x”  ', 140, 40), rawLine('pass', 180, 60)),
        },
      }),
    );
    const { engine, created, createWorker } = setup({}, [code]);
    const outcome = await engine.run(imageJob({ mode: 'code' }), noProgress);
    const config = (createWorker.mock.calls[0] ?? [])[3] as Record<string, string>;
    expect(config).toMatchObject({ load_system_dawg: '0', load_freq_dawg: '0' });
    expect(created[0]?.setParameters).toHaveBeenCalledWith({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    expect(outcome.pages[0]?.text).toBe('def f():\n    return "x"\n        pass');
  });

  it('falls back to Tesseract’s own text in code mode when it reports no lines', async () => {
    const plain = makeWorker(() => Promise.resolve({ data: { text: 'x = 1\n', blocks: null } }));
    const { engine } = setup({}, [plain]);
    const outcome = await engine.run(imageJob({ mode: 'code' }), noProgress);
    expect(outcome.pages[0]?.text).toBe('x = 1');
  });

  it('terminates the worker when the run is over', async () => {
    const { engine, created } = setup();
    await engine.run(imageJob(), noProgress);
    expect(created[0]?.terminate).toHaveBeenCalledTimes(1);
  });

  it('is done with an empty page when nothing could be read', async () => {
    const empty = makeWorker(() => Promise.resolve({ data: { text: '', blocks: [] } }));
    const { engine } = setup({}, [empty]);
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.status).toBe('done');
    expect(outcome.pages[0]).toMatchObject({ text: '', words: 0, confidence: null });
  });

  it('refuses an unreadable or oversized image before touching the engine', async () => {
    const unreadable = setup({ inspectImage: () => Promise.resolve(null) });
    const first = await unreadable.engine.run(imageJob(), noProgress);
    expect(first.status).toBe('error');
    expect(first.error?.code).toBe('decode-failed');
    expect(first.error?.message).toContain('shot.png');
    expect(unreadable.createWorker).not.toHaveBeenCalled();

    const huge = setup({ inspectImage: () => Promise.resolve({ format: 'png', width: 20_000, height: 20_000 }) });
    const second = await huge.engine.run(imageJob(), noProgress);
    expect(second.error?.code).toBe('decode-failed');
    expect(second.error?.message).toContain('MP');
    expect(huge.createWorker).not.toHaveBeenCalled();
  });

  it('refuses an image whose header cannot be read at all', async () => {
    const { engine, createWorker } = setup({ inspectImage: () => Promise.reject(new Error('read failed')) });
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.error?.code).toBe('decode-failed');
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('reports an image that cannot be prepared', async () => {
    const { engine } = setup({ prepareImage: () => Promise.reject(new Error('decode exploded')) });
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.error).toMatchObject({ code: 'decode-failed' });
    expect(outcome.error?.message).toContain('decode exploded');
  });
});

describe('failures', () => {
  it('reports an engine that fails to load, and leaves nothing running', async () => {
    const { engine, createWorker } = setup();
    createWorker.mockImplementationOnce(() => Promise.reject('Network error while fetching http://localhost/ocr/x/worker.min.js'));
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.status).toBe('error');
    expect(outcome.error?.code).toBe('engine-failed');
    expect(outcome.error?.message).toContain('Network error');
    expect(outcome.error?.message).toContain('nothing has left your device');
  });

  it('reports a tesseract.js that did not load', async () => {
    const { engine } = setup({ loadTesseract: () => Promise.reject(new Error('chunk failed')) });
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.error?.code).toBe('engine-failed');
  });

  it('reports recognition that fails, with the reason, even when it is a plain string', async () => {
    const broken = makeWorker(() => Promise.reject('Error attempting to read image.'));
    const { engine, created } = setup({}, [broken]);
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.error?.code).toBe('ocr-failed');
    expect(outcome.error?.message).toContain('Error attempting to read image.');
    expect(created[0]?.terminate).toHaveBeenCalled();
  });

  it('reports a failed setParameters as an engine problem and still terminates the worker', async () => {
    const worker = makeWorker();
    worker.setParameters.mockImplementationOnce(() => Promise.reject(new Error('bad parameter')));
    const { engine } = setup({}, [worker]);
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.error?.code).toBe('engine-failed');
    expect(worker.terminate).toHaveBeenCalled();
  });

  it('survives a worker whose terminate() rejects', async () => {
    const worker = makeWorker();
    worker.terminate.mockImplementation(() => Promise.reject(new Error('already gone')));
    const { engine } = setup({}, [worker]);
    await expect(engine.run(imageJob(), noProgress)).resolves.toMatchObject({ status: 'done' });
  });
});

describe('a PDF run', () => {
  const layer = (pageNumber: number, text: string) => ({ pageNumber, text });
  const LONG = 'This page has a real embedded text layer with plenty of words.';

  it('uses the text layer and never starts the engine when every page has one', async () => {
    const readTextLayers = vi.fn(() => Promise.resolve({ pages: [layer(1, LONG), layer(2, LONG)], totalPages: 2, cancelled: false, problem: null }));
    const renderPdfPage = vi.fn();
    const { engine, createWorker } = setup({ readTextLayers, renderPdfPage });
    const outcome = await engine.run(pdfJob([1, 2]), noProgress);
    expect(outcome.status).toBe('done');
    expect(outcome.pages.map((page) => page.source)).toEqual(['text-layer', 'text-layer']);
    expect(createWorker).not.toHaveBeenCalled();
    expect(renderPdfPage).not.toHaveBeenCalled();
  });

  it('OCRs only the pages that lack a text layer, and keeps page order', async () => {
    const readTextLayers = vi.fn(() => Promise.resolve({ pages: [layer(1, LONG), layer(2, '3'), layer(3, '')], totalPages: 3, cancelled: false, problem: null }));
    const renderPdfPage = vi.fn(() => Promise.resolve({ blob: new Blob(['jpg']), cancelled: false, error: null }));
    const { engine, createWorker } = setup({ readTextLayers, renderPdfPage });
    const outcome = await engine.run(pdfJob([1, 2, 3]), noProgress);
    expect(outcome.pages.map((page) => [page.pageNumber, page.source])).toEqual([
      [1, 'text-layer'],
      [2, 'ocr'],
      [3, 'ocr'],
    ]);
    expect(renderPdfPage.mock.calls.map((call) => (call as unknown as [Uint8Array, number])[1])).toEqual([2, 3]);
    expect(createWorker).toHaveBeenCalledTimes(1);
  });

  it('OCRs every page, without reading text layers, when asked to', async () => {
    const readTextLayers = vi.fn();
    const renderPdfPage = vi.fn(() => Promise.resolve({ blob: new Blob(['jpg']), cancelled: false, error: null }));
    const { engine } = setup({ readTextLayers, renderPdfPage });
    const outcome = await engine.run(pdfJob([4, 6], { ocrEveryPage: true }), noProgress);
    expect(readTextLayers).not.toHaveBeenCalled();
    expect(outcome.pages.map((page) => [page.pageNumber, page.source])).toEqual([
      [4, 'ocr'],
      [6, 'ocr'],
    ]);
  });

  it('reuses one worker for all pages of a run', async () => {
    const { engine, createWorker, created } = setup();
    await engine.run(pdfJob([1, 2, 3], { ocrEveryPage: true }), noProgress);
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(created[0]?.recognize).toHaveBeenCalledTimes(3);
    expect(created[0]?.terminate).toHaveBeenCalledTimes(1);
  });

  it('applies code normalisation to text-layer pages in code mode only', async () => {
    const curly = 'The “quoted” ﬁle name has a long enough text layer to count.';
    const readTextLayers = () => Promise.resolve({ pages: [layer(1, curly)], totalPages: 1, cancelled: false, problem: null });
    const { engine } = setup({ readTextLayers });
    const code = await engine.run(pdfJob([1], { mode: 'code' }), noProgress);
    expect(code.pages[0]?.text).toContain('"quoted" file');
    const prose = await engine.run(pdfJob([1], { mode: 'text' }), noProgress);
    expect(prose.pages[0]?.text).toContain('“quoted” ﬁle');
  });

  it('is done with no pages for an empty page list', async () => {
    const { engine, createWorker } = setup();
    const outcome = await engine.run(pdfJob([]), noProgress);
    expect(outcome).toMatchObject({ status: 'done', pages: [] });
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('reports an encrypted or damaged PDF in plain words, before starting the engine', async () => {
    const encrypted = setup({
      readTextLayers: () =>
        Promise.resolve({ pages: [], totalPages: 0, cancelled: false, problem: { kind: 'encrypted', message: 'This PDF is password-protected.' } }),
    });
    const first = await encrypted.engine.run(pdfJob([1]), noProgress);
    expect(first.error).toEqual({ code: 'encrypted-pdf', message: 'This PDF is password-protected.' });
    expect(encrypted.createWorker).not.toHaveBeenCalled();

    const damaged = setup({
      readTextLayers: () =>
        Promise.resolve({ pages: [], totalPages: 0, cancelled: false, problem: { kind: 'invalid', message: 'This file is not a valid PDF, or it is damaged.' } }),
    });
    expect((await damaged.engine.run(pdfJob([1]), noProgress)).error?.code).toBe('invalid-pdf');
  });

  it('reports a page that cannot be rendered, and an encrypted PDF found while rendering', async () => {
    const failing = setup({ renderPdfPage: () => Promise.resolve({ blob: null, cancelled: false, error: 'Preview unavailable: out of memory' }) });
    const first = await failing.engine.run(pdfJob([5], { ocrEveryPage: true }), noProgress);
    expect(first.error?.code).toBe('decode-failed');
    expect(first.error?.message).toContain('Page 5');

    const locked = setup({ renderPdfPage: () => Promise.resolve({ blob: null, cancelled: false, error: 'Preview unavailable: No password given' }) });
    expect((await locked.engine.run(pdfJob([1], { ocrEveryPage: true }), noProgress)).error?.code).toBe('encrypted-pdf');
  });

  it('keeps the pages finished before a failure', async () => {
    let calls = 0;
    const renderPdfPage = () =>
      Promise.resolve(++calls === 1 ? { blob: new Blob(['jpg']), cancelled: false, error: null } : { blob: null, cancelled: false, error: 'boom' });
    const { engine } = setup({ renderPdfPage });
    const outcome = await engine.run(pdfJob([1, 2], { ocrEveryPage: true }), noProgress);
    expect(outcome.status).toBe('error');
    expect(outcome.pages.map((page) => page.pageNumber)).toEqual([1]);
  });
});

describe('progress', () => {
  it('maps tesseract.js log messages to stages and ignores the rest', async () => {
    const seen: OcrProgress[] = [];
    const { engine, createWorker } = setup();
    createWorker.mockImplementationOnce((...args: unknown[]) => {
      const { logger } = args[2] as CreateWorkerOptions;
      logger({ status: 'loading tesseract core', progress: 0.25 });
      logger({ status: 'loading language traineddata', progress: 0.5 });
      logger({ status: 'some new status', progress: 1 });
      logger({ status: 'recognizing text', progress: Number.NaN });
      return Promise.resolve(makeWorker());
    });
    await engine.run(imageJob(), (progress) => seen.push(progress));
    expect(seen.filter((p) => p.stage === 'engine').map((p) => p.fraction)).toContain(0.25);
    expect(seen.find((p) => p.stage === 'language')?.fraction).toBe(0.5);
    expect(seen.some((p) => p.fraction === 1 && p.stage !== 'text-layer')).toBe(false);
    expect(seen.filter((p) => p.stage === 'recognizing').some((p) => p.fraction === null)).toBe(true);
  });

  it('says which page of a PDF is being worked on', async () => {
    const seen: OcrProgress[] = [];
    const { engine } = setup();
    await engine.run(pdfJob([3, 9], { ocrEveryPage: true }), (progress) => seen.push(progress));
    const rendering = seen.filter((p) => p.stage === 'rendering');
    expect(rendering.map((p) => [p.pageIndex, p.pageCount, p.pageNumber])).toEqual([
      [1, 2, 3],
      [2, 2, 9],
    ]);
  });

  it('reports a single image as one page without a PDF page number', async () => {
    const seen: OcrProgress[] = [];
    const { engine } = setup();
    await engine.run(imageJob(), (progress) => seen.push(progress));
    expect(seen.every((p) => p.pageCount === 1 && p.pageNumber === null)).toBe(true);
  });
});

describe('cancel, replace and dispose', () => {
  it('cancel() stops a recognition that would never finish, and terminates the worker', async () => {
    const stuck = makeWorker(() => never());
    const { engine } = setup({}, [stuck]);
    const running = engine.run(imageJob(), noProgress);
    await flush();
    expect(stuck.recognize).toHaveBeenCalled();
    engine.cancel();
    const outcome = await running;
    expect(outcome).toMatchObject({ status: 'cancelled', error: null });
    expect(stuck.terminate).toHaveBeenCalledTimes(1);
  });

  it('keeps the PDF pages finished before the cancel', async () => {
    const worker = makeWorker();
    let recognised = 0;
    worker.recognize.mockImplementation(() => {
      recognised += 1;
      return recognised === 1 ? Promise.resolve({ data: { text: 'first page', blocks: [] } }) : never();
    });
    const { engine } = setup({}, [worker]);
    const running = engine.run(pdfJob([1, 2, 3], { ocrEveryPage: true }), noProgress);
    await flush();
    engine.cancel();
    const outcome = await running;
    expect(outcome.status).toBe('cancelled');
    expect(outcome.pages.map((page) => page.pageNumber)).toEqual([1]);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('can run again after a cancel, with a fresh worker', async () => {
    const stuck = makeWorker(() => never());
    const fresh = makeWorker();
    const { engine, createWorker } = setup({}, [stuck, fresh]);
    const first = engine.run(imageJob(), noProgress);
    await flush();
    engine.cancel();
    await first;
    const second = await engine.run(imageJob(), noProgress);
    expect(second.status).toBe('done');
    expect(createWorker).toHaveBeenCalledTimes(2);
    expect(fresh.terminate).toHaveBeenCalledTimes(1);
  });

  it('a new run replaces the one in progress and terminates its worker', async () => {
    const stuck = makeWorker(() => never());
    const fresh = makeWorker();
    const { engine } = setup({}, [stuck, fresh]);
    const first = engine.run(imageJob(), noProgress);
    await flush();
    const second = engine.run(imageJob({ language: 'ind' }), noProgress);
    expect((await first).status).toBe('cancelled');
    expect((await second).status).toBe('done');
    expect(stuck.terminate).toHaveBeenCalledTimes(1);
    expect(fresh.terminate).toHaveBeenCalledTimes(1);
  });

  it('terminates a worker that finishes starting after the run was cancelled', async () => {
    const starting = deferred<ReturnType<typeof makeWorker>>();
    const late = makeWorker();
    const { engine, createWorker } = setup();
    createWorker.mockImplementationOnce(() => starting.promise);
    const running = engine.run(imageJob(), noProgress);
    await flush();
    engine.cancel();
    expect((await running).status).toBe('cancelled');
    starting.resolve(late);
    await flush();
    expect(late.terminate).toHaveBeenCalledTimes(1);
    expect(late.recognize).not.toHaveBeenCalled();
  });

  it('cancelling while the PDF text layer is being read resolves as cancelled', async () => {
    const reading = deferred<never>();
    const { engine, createWorker } = setup({ readTextLayers: () => reading.promise });
    const running = engine.run(pdfJob([1]), noProgress);
    await flush();
    engine.cancel();
    expect((await running).status).toBe('cancelled');
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('dispose() terminates the active worker and leaves the engine usable', async () => {
    const stuck = makeWorker(() => never());
    const { engine } = setup({}, [stuck]);
    const running = engine.run(imageJob(), noProgress);
    await flush();
    engine.dispose();
    expect((await running).status).toBe('cancelled');
    expect(stuck.terminate).toHaveBeenCalledTimes(1);
    expect((await engine.run(imageJob(), noProgress)).status).toBe('done');
  });

  it('cancel() and dispose() with nothing running do nothing', () => {
    const { engine } = setup();
    expect(() => {
      engine.cancel();
      engine.dispose();
    }).not.toThrow();
  });
});

describe('the default tesseract.js loader', () => {
  it('finds createWorker on the default export of a CommonJS module', async () => {
    const worker = makeWorker();
    tesseract.createWorker.mockResolvedValue(worker);
    const engine = createOcrEngine({
      inspectImage: () => Promise.resolve(PAGE_HEADER),
      prepareImage: () => Promise.resolve({ blob: new Blob(['png']), notes: [] }),
      paths: () => PATHS,
    });
    const outcome = await engine.run(imageJob(), noProgress);
    expect(outcome.status).toBe('done');
    expect(tesseract.createWorker).toHaveBeenCalledTimes(1);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});
