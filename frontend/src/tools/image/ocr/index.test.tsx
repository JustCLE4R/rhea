import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as PdfThumbnailsModule from '@/lib/pdf-thumbnails';
import OcrTool from './index';
import type { OcrArea, PageResult } from './logic';
import type { OcrJob, OcrOutcome } from './ocr';

// The engine (tesseract.js, canvas, pdf.js) is a stand-in: these tests are about the page, not the reading. What the
// page asks the engine for, and what it shows of the answer, is the real code.
const mocks = vi.hoisted(() => ({ run: vi.fn(), cancel: vi.fn(), dispose: vi.fn(), inspectImage: vi.fn(), inspectPdf: vi.fn() }));

vi.mock('./ocr', () => ({
  createOcrEngine: () => ({ run: mocks.run, cancel: mocks.cancel, dispose: mocks.dispose }),
  inspectImage: mocks.inspectImage,
}));
vi.mock('@/lib/pdf-text', () => ({ inspectPdf: mocks.inspectPdf }));
vi.mock('@/lib/pdf-thumbnails', async (importOriginal) => ({
  ...(await importOriginal<typeof PdfThumbnailsModule>()),
  renderPdfThumbnails: () => Promise.resolve(),
}));

const block = (pageNumber: number, text: string, confidence: number | null = 90): PageResult => ({
  pageNumber,
  source: 'ocr',
  text,
  words: text === '' ? 0 : text.split(/\s+/).length,
  lines: text === '' ? 0 : 1,
  confidence: text === '' ? null : confidence,
});

const done = (pages: PageResult[]): OcrOutcome => ({ status: 'done', pages, notes: [], error: null });

beforeEach(() => {
  mocks.run.mockReset().mockResolvedValue(done([block(1, 'whole image text')]));
  mocks.inspectImage.mockReset().mockResolvedValue({ format: 'png', width: 4000, height: 2000 });
  mocks.inspectPdf.mockReset().mockResolvedValue({ problem: null, totalPages: 3 });
  URL.createObjectURL = vi.fn(() => 'blob:ocr-preview');
  URL.revokeObjectURL = vi.fn();
  // The preview is 400 × 200 on screen, a tenth of the 4000 × 2000 picture.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200, toJSON: () => ({}) } as DOMRect);
});

function renderTool() {
  const rootRoute = createRootRoute({ component: OcrTool });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  return { router, ...render(<RouterProvider router={router} />) };
}

type User = ReturnType<typeof userEvent.setup>;
const png = (name = 'invoice.png') => new File(['x'], name, { type: 'image/png' });
const pdfFile = () => new File(['%PDF-1.7 fake'], 'scan.pdf', { type: 'application/pdf' });

/** Opens a file and lets the preview "load": jsdom decodes no pictures, so the load event is sent by hand. */
async function openImage(user: User, container: HTMLElement, file = png(), size = { width: 4000, height: 2000 }) {
  await screen.findByText(/Drop an image or PDF here/);
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('the file input is missing');
  await user.upload(input, file);
  const preview = await screen.findByRole('img', { name: 'Preview of the selected image' });
  Object.defineProperty(preview, 'naturalWidth', { value: size.width, configurable: true });
  Object.defineProperty(preview, 'naturalHeight', { value: size.height, configurable: true });
  fireEvent.load(preview);
  // The controls appear once the picture's size is known (or, for a picture too small for any area, a sentence saying so).
  await screen.findByText(/of 10 areas|too small to draw areas on/);
}

const addArea = (user: User) => user.click(screen.getByRole('button', { name: /add area/i }));
const readButton = () => screen.getByRole('button', { name: /^Read / });
const lastJob = (): OcrJob => {
  const call = mocks.run.mock.calls.at(-1);
  if (!call) throw new Error('the engine was not asked to read anything');
  return call[0] as OcrJob;
};
const areasOf = (job: OcrJob): { x: number; y: number; width: number; height: number }[] => {
  if (job.source.kind !== 'image') throw new Error('an image job was expected');
  return [...(job.source.areas ?? [])];
};
const output = () => screen.getByRole('textbox', { name: 'Recognised text' });

describe('OCR by areas', () => {
  it('shows the area controls once the picture has loaded, and reads the whole image while there are none', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    expect(screen.getByText('0 of 10 areas')).toBeInTheDocument();
    expect(readButton()).toHaveTextContent('Read text');

    await user.click(readButton());
    await waitFor(() => expect(output()).toHaveValue('whole image text'));
    const job = lastJob();
    expect(job.source.kind).toBe('image');
    expect(areasOf(job)).toEqual([]);
    expect('areas' in job.source).toBe(false); // exactly the job it always was
  });

  it('reads only the areas, in order, and shows one block each, joined by a blank line', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await addArea(user);
    expect(readButton()).toHaveTextContent('Read 2 areas');

    mocks.run.mockResolvedValue(done([block(1, 'Invoice 42', 91.2), block(2, 'Total due 9.00', 55)]));
    await user.click(readButton());
    await waitFor(() => expect(output()).toHaveValue('Invoice 42\n\nTotal due 9.00'));

    // The engine was asked for exactly the two areas, in their order, on the upright picture the user saw.
    const job = lastJob();
    const areas = areasOf(job);
    expect(areas).toHaveLength(2);
    expect(areas[0]).toEqual({ x: 1000, y: 500, width: 2000, height: 1000 });
    expect(job.source).toMatchObject({ kind: 'image', imageSize: { width: 4000, height: 2000 } });

    // The result says which block is which area, how much each found, and flags the shaky one.
    const list = screen.getByRole('list', { name: 'What each area read' });
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Area 1: 2 words, 91% confidence', 'Area 2: 3 words, 55% confidence']);
    expect(screen.getByText('2 areas read')).toBeInTheDocument();
    expect(screen.getByText(/Low confidence on area 2: check it against the original/)).toBeInTheDocument();
    expect(readButton()).toHaveTextContent('Read 2 areas again');
  });

  it('never sends the image anywhere else: the job holds the original file and nothing changed it', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    const file = png('menu.png');
    await openImage(user, container, file);
    await addArea(user);
    await user.click(readButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    const { source } = lastJob();
    expect(source.kind === 'image' && source.file).toBe(file);
  });

  it('moves an area and reads again without opening the file again', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await user.click(readButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(1));
    const first = areasOf(lastJob())[0];

    const target = screen.getByRole('group', { name: 'Area 1' });
    act(() => target.focus());
    fireEvent.keyDown(target, { key: 'ArrowRight' });
    fireEvent.keyDown(target, { key: 'ArrowRight', shiftKey: true });
    await user.click(readButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(2));
    expect(areasOf(lastJob())[0]).toEqual({ ...first, x: (first?.x ?? 0) + 40, width: (first?.width ?? 0) + 40 });
    expect(mocks.inspectImage).toHaveBeenCalledTimes(1); // the file was opened once
  });

  it('Clear areas goes back to reading the whole image', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await addArea(user);
    await user.click(screen.getByRole('button', { name: /clear areas/i }));
    expect(readButton()).toHaveTextContent('Read text');
    await user.click(readButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    expect('areas' in lastJob().source).toBe(false);
  });

  it('deleting an area renumbers the rest, and the read follows the new numbers', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await addArea(user);
    await addArea(user);
    const before = within(screen.getByRole('list', { name: 'Areas to read' })).getAllByRole('listitem').map((item) => item.textContent);
    expect(before).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Remove area 2' }));
    expect(screen.getAllByRole('group', { name: /^Area \d$/ }).map((node) => node.getAttribute('aria-label'))).toEqual(['Area 1', 'Area 2']);
    await user.click(readButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    expect(areasOf(lastJob())).toHaveLength(2);
  });

  it('keeps the blocks already read when the run is cancelled or fails, and says so in areas', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await addArea(user);

    mocks.run.mockResolvedValue({ status: 'cancelled', pages: [block(1, 'first block')], notes: [], error: null } satisfies OcrOutcome);
    await user.click(readButton());
    expect(await screen.findByText('Cancelled. The 1 area finished before that is kept below.')).toBeInTheDocument();
    expect(output()).toHaveValue('first block');

    mocks.run.mockResolvedValue({
      status: 'error',
      pages: [block(1, 'first block'), block(2, 'second block')],
      notes: [],
      error: { code: 'ocr-failed', message: 'Text recognition failed. Try again.' },
    } satisfies OcrOutcome);
    await user.click(readButton());
    expect(await screen.findByText('Text recognition failed. Try again. The 2 areas read before that are kept below.')).toBeInTheDocument();
    expect(output()).toHaveValue('first block\n\nsecond block');
  });

  it('says so when no area held any text', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    mocks.run.mockResolvedValue(done([block(1, '')]));
    await user.click(readButton());
    expect(await screen.findByText(/No text was found in the areas/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'What each area read' })).toHaveTextContent('Area 1: no text found');
  });

  it('locks the areas while a read runs, and unlocks them when it ends', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    let finish: (outcome: OcrOutcome) => void = () => undefined;
    mocks.run.mockImplementation(() => new Promise<OcrOutcome>((resolve) => (finish = resolve)));
    await user.click(readButton());
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add area/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /clear areas/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove area 1' })).toBeDisabled();

    await act(async () => finish(done([block(1, 'text')])));
    await waitFor(() => expect(screen.getByRole('button', { name: /add area/i })).toBeEnabled());
  });

  it('shows the progress by area', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await addArea(user);
    mocks.run.mockImplementation((_job: OcrJob, onProgress: (progress: unknown) => void) => {
      onProgress({ stage: 'recognizing', fraction: 0.5, pageIndex: 2, pageCount: 2, pageNumber: null, unit: 'area' });
      return new Promise<OcrOutcome>(() => undefined);
    });
    await user.click(readButton());
    expect(await screen.findByText('Recognising area 2 of 2 · 50%')).toBeInTheDocument();
  });

  it('drops the areas when another file is loaded, and the old result with them', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await addArea(user);
    expect(screen.getAllByRole('group', { name: /^Area \d$/ })).toHaveLength(2);

    // A screenshot pasted on the page replaces the file, as it always has.
    const pasted = png('pasted.png');
    const paste = createEvent.paste(document.body, { clipboardData: { items: [{ kind: 'file', getAsFile: () => pasted }] } });
    await act(async () => {
      fireEvent(document.body, paste);
    });
    const preview = await screen.findByRole('img', { name: 'Preview of the selected image' });
    Object.defineProperty(preview, 'naturalWidth', { value: 800, configurable: true });
    Object.defineProperty(preview, 'naturalHeight', { value: 600, configurable: true });
    fireEvent.load(preview);
    await screen.findByText('0 of 10 areas');
    expect(screen.queryAllByRole('group', { name: /^Area \d$/ })).toHaveLength(0);
    expect(readButton()).toHaveTextContent('Read text');
  });

  it('removing the file drops its areas', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText(/Drop an image or PDF here/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Area 1' })).toBeNull();
  });

  it('keeps the areas out of the address, the shared store and storage', async () => {
    const user = userEvent.setup();
    const { container, router } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await addArea(user);
    expect(router.state.location.search).toEqual({});
    expect(window.location.search).toBe('');
    expect(localStorage.getItem('rhea-preferences')).toBeNull();
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index) ?? '';
      expect(localStorage.getItem(key) ?? '').not.toMatch(/"width":2000|areas/);
    }
    expect(sessionStorage.length).toBe(0);
  });

  it('cannot draw an area on a picture too small to hold one, and still reads it', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container, png('dot.png'), { width: 6, height: 6 });
    expect(screen.getByText(/too small to draw areas on/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add area/i })).toBeNull();
    await user.click(readButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    expect('areas' in lastJob().source).toBe(false);
  });
});

describe('a PDF', () => {
  it('has no area controls, says areas work on images, and is read page by page as before', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await screen.findByText(/Drop an image or PDF here/);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('the file input is missing');
    await user.upload(input, pdfFile());

    expect(await screen.findByText(/Drawing areas to read only part of a file works on images/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add area/i })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Areas on the image' })).toBeNull();
    expect(readButton()).toHaveTextContent('Read text');

    mocks.run.mockResolvedValue({ status: 'done', pages: [{ ...block(1, 'page one'), source: 'text-layer' }], notes: [], error: null } satisfies OcrOutcome);
    await user.click(readButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    expect(lastJob().source).toMatchObject({ kind: 'pdf', pages: [1, 2, 3] });
    expect(areasOf({ ...lastJob(), source: { kind: 'image', file: png() } })).toEqual([]);
    await waitFor(() => expect(output()).toHaveValue('--- Page 1 (text layer) ---\npage one'));
  });
});

// A reminder for whoever changes the types: an `OcrArea` is what the editor keeps, and the job gets plain rectangles.
describe('the job carries rectangles, not editor state', () => {
  it('leaves the ids out', async () => {
    const user = userEvent.setup();
    const { container } = renderTool();
    await openImage(user, container);
    await addArea(user);
    await user.click(readButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    const area = areasOf(lastJob())[0] as Partial<OcrArea> | undefined;
    expect(area).toBeDefined();
    expect(area && 'id' in area).toBe(false);
  });
});
