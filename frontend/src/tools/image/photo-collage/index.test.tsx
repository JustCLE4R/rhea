import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as DownloadModule from '@/lib/download';
import type * as ImageCanvasModule from '@/lib/image-canvas';
import type * as CanvasModule from './canvas';
import PhotoCollageTool from './index';
import type { Doc, ImportSkip } from './logic';
import type { NewPicture } from './store';

// jsdom cannot decode a picture, encode one, download a file or reach the clipboard, so those four edges are
// stand-ins. Everything between them (the editor, the panels, the undo history, the picture store) is the real code.
const mocks = vi.hoisted(() => ({
  loadPhoto: vi.fn(),
  exportCollage: vi.fn(),
  downloadBlob: vi.fn(),
  copyImageToClipboard: vi.fn(),
}));

vi.mock('./photos', () => ({ loadPhoto: mocks.loadPhoto }));
vi.mock('./canvas', async (importOriginal) => ({ ...(await importOriginal<typeof CanvasModule>()), exportCollage: mocks.exportCollage }));
vi.mock('@/lib/download', async (importOriginal) => ({ ...(await importOriginal<typeof DownloadModule>()), downloadBlob: mocks.downloadBlob }));
vi.mock('@/lib/image-canvas', async (importOriginal) => ({
  ...(await importOriginal<typeof ImageCanvasModule>()),
  canCopyImage: () => true,
  copyImageToClipboard: mocks.copyImageToClipboard,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const SIZES: Record<string, [number, number]> = { 'wide.jpg': [2000, 1000], 'tall.jpg': [1000, 2000] };

/** Every picture the stand-in decoder made, so a test can see which ones the tool closed. */
let made: NewPicture[] = [];

function fakePicture(file: File): NewPicture {
  const [width, height] = SIZES[file.name] ?? [1200, 800];
  const picture: NewPicture = {
    bitmap: { width, height, close: vi.fn() } as unknown as ImageBitmap,
    width,
    height,
    name: file.name.replace(/\.[^.]+$/, ''),
    hasAlpha: false,
    thumb: '',
  };
  made.push(picture);
  return picture;
}

beforeEach(() => {
  made = [];
  mocks.loadPhoto.mockImplementation(async (file: File) => {
    if (file.name.endsWith('.txt')) {
      const skip: ImportSkip = { name: file.name, reason: 'not-picture', message: `${file.name} is not a picture.` };
      return { ok: false, skip };
    }
    if (file.name.startsWith('bad')) {
      const skip: ImportSkip = { name: file.name, reason: 'decode', message: `${file.name} could not be decoded. It may be damaged.` };
      return { ok: false, skip };
    }
    return { ok: true, picture: fakePicture(file) };
  });
  mocks.exportCollage.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  mocks.copyImageToClipboard.mockResolvedValue({ ok: true });
  // jsdom has no 2D context (and complains loudly); the tool skips drawing when there is none.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext']);
});

function renderTool() {
  const rootRoute = createRootRoute({ component: PhotoCollageTool });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  return render(<RouterProvider router={router} />);
}

type User = ReturnType<typeof userEvent.setup>;

const jpeg = (name: string) => new File(['x'], name, { type: 'image/jpeg' });
const notes = () => new File(['x'], 'notes.txt', { type: 'text/plain' });

async function addPhotos(user: User, ...names: string[]) {
  await user.upload(screen.getByLabelText('Choose photos to add'), names.map(jpeg));
}

const layerList = () => screen.getByRole('list', { name: 'Photos, top of the stack first' });
const counter = (count: number) => `1080 × 1080 px · ${count} of 30 photos`;
const stage = () => screen.getByRole('group', { name: /^Collage canvas/ });

describe('Photo Collage tool', () => {
  it('adds the photos a user chooses and says which ones it could not open', async () => {
    const user = userEvent.setup();
    renderTool();
    expect(await screen.findByText('Add photos to start')).toBeInTheDocument();
    expect(screen.getByText(counter(0))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

    await addPhotos(user, 'wide.jpg', 'bad.jpg', 'tall.jpg');

    expect(await screen.findByText('Added 2 photos.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('bad.jpg could not be decoded. It may be damaged.');
    expect(screen.getByText(counter(2))).toBeInTheDocument();
    // The newest photo is on top of the stack and selected.
    expect(within(layerList()).getByRole('button', { name: 'tall', pressed: true })).toBeInTheDocument();
    expect(within(layerList()).getByRole('button', { name: 'wide', pressed: false })).toBeInTheDocument();
    expect(screen.queryByText('Add photos to start')).not.toBeInTheDocument();
  });

  it('draws each flip button with the picture of the flip its label names, and each one flips the photo that way', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg');
    await screen.findByText('Added 1 photo.');

    const horizontal = () => screen.getByRole('button', { name: 'Flip horizontally' });
    const vertical = () => screen.getByRole('button', { name: 'Flip vertically' });
    // A vertical dashed line with a caret on each side is the left-to-right mirror; a horizontal one is upside down (troubleshooting #21c).
    expect(horizontal().querySelector('svg')).toHaveClass('lucide-carets-to-axis-dashed-vertical');
    expect(vertical().querySelector('svg')).toHaveClass('lucide-carets-to-axis-dashed-horizontal');
    expect(horizontal()).toHaveAttribute('aria-pressed', 'false');
    expect(vertical()).toHaveAttribute('aria-pressed', 'false');

    // What the export is given shows which way a button turned the photo. The panel with the buttons is shown again afterwards.
    const flipsOnExport = async () => {
      await user.click(screen.getByRole('tab', { name: 'Export' }));
      const before = mocks.exportCollage.mock.calls.length;
      await user.click(screen.getByRole('button', { name: 'Download PNG' }));
      await waitFor(() => expect(mocks.exportCollage.mock.calls.length).toBe(before + 1));
      const exported = mocks.exportCollage.mock.calls[before]?.[0] as Doc;
      await user.click(screen.getByRole('tab', { name: 'Photo' }));
      return { flipX: exported.layers[0]?.flipX, flipY: exported.layers[0]?.flipY };
    };

    await user.click(horizontal());
    expect(horizontal()).toHaveAttribute('aria-pressed', 'true');
    expect(vertical()).toHaveAttribute('aria-pressed', 'false');
    expect(await flipsOnExport()).toEqual({ flipX: true, flipY: false });

    await user.click(vertical());
    expect(vertical()).toHaveAttribute('aria-pressed', 'true');
    expect(await flipsOnExport()).toEqual({ flipX: true, flipY: true });

    await user.click(horizontal());
    expect(horizontal()).toHaveAttribute('aria-pressed', 'false');
    expect(vertical()).toHaveAttribute('aria-pressed', 'true');
    expect(await flipsOnExport()).toEqual({ flipX: false, flipY: true });
  });

  it('hides a photo, and Undo and Redo (the buttons or Ctrl+Z) step through it', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg', 'tall.jpg');
    await screen.findByText('Added 2 photos.');

    await user.click(screen.getByRole('button', { name: 'Hide tall' }));
    expect(screen.getByRole('button', { name: 'Show tall', pressed: true })).toBeInTheDocument();
    expect(within(layerList()).getByRole('button', { name: 'tall, hidden' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Hide tall' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByRole('button', { name: 'Show tall' })).toBeInTheDocument();

    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('button', { name: 'Hide tall' })).toBeInTheDocument();
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(screen.getByRole('button', { name: 'Show tall' })).toBeInTheDocument();
  });

  it('deletes the selected photo with the Delete key on the canvas, and Undo brings it back', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg', 'tall.jpg');
    await screen.findByText('Added 2 photos.');

    act(() => stage().focus());
    await user.keyboard('{Delete}');
    expect(await screen.findByText('Deleted 1 photo. Undo brings it back.')).toBeInTheDocument();
    expect(screen.getByText(counter(1))).toBeInTheDocument();
    expect(within(layerList()).queryByRole('button', { name: 'tall' })).not.toBeInTheDocument();
    // The deleted photo's picture stays in memory: Undo needs it.
    expect(made[1]?.bitmap.close).not.toHaveBeenCalled();

    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByText(counter(2))).toBeInTheDocument();
    expect(within(layerList()).getByRole('button', { name: 'tall' })).toBeInTheDocument();
    // The status line describes the last thing that happened, so the next step clears it.
    expect(screen.queryByText(/Deleted 1 photo/)).not.toBeInTheDocument();
  });

  it('leaves the shortcuts alone while a number field has the focus', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg', 'tall.jpg');
    await screen.findByText('Added 2 photos.');
    const selected = () => within(layerList()).getAllByRole('button', { pressed: true });
    expect(selected()).toHaveLength(1);

    await user.click(screen.getByLabelText(/^Width/));
    await user.keyboard('{Control>}a{/Control}');
    expect(selected()).toHaveLength(1);
    await user.keyboard('{Delete}');
    expect(screen.getByText(counter(2))).toBeInTheDocument();

    // Outside a field the same keys act on the whole canvas.
    act(() => stage().focus());
    await user.keyboard('{Control>}a{/Control}');
    expect(selected()).toHaveLength(2);
    await user.keyboard('{Escape}');
    expect(within(layerList()).queryByRole('button', { pressed: true })).not.toBeInTheDocument();
  });

  it('opens the crop view as a mode: the panels are locked, Undo is off, Escape closes it and the canvas gets the focus back', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg');
    await screen.findByText('Added 1 photo.');
    // An edit, so that Undo would be available if the crop view did not lock it.
    await user.click(screen.getByRole('button', { name: 'Lock wide' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /^Crop photo/ }));
    const view = await screen.findByRole('group', { name: /^Crop view/ });
    await waitFor(() => expect(view).toHaveFocus());
    expect(screen.getByLabelText('Editor panels')).toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('group', { name: /^Crop view/ })).not.toBeInTheDocument());
    expect(screen.getByLabelText('Editor panels')).not.toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    await waitFor(() => expect(stage()).toHaveFocus());
  });

  it('applies a typed crop with Done as one undo step', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg');
    await screen.findByText('Added 1 photo.');
    expect(screen.getByText(/Showing 2000 × 1000 px of the photo.s 2000 × 1000 px\./)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Crop photo/ }));
    const box = within(await screen.findByRole('group', { name: /^Crop box/ }));
    const width = box.getByLabelText(/^Width/);
    await user.clear(width);
    await user.type(width, '500');
    await user.tab();
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByText('Crop applied.')).toBeInTheDocument();
    expect(screen.getByText(/Showing 500 × 1000 px of the photo.s 2000 × 1000 px\./)).toBeInTheDocument();
    // One step: a single Undo shows the whole photo again.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText(/Showing 2000 × 1000 px of the photo.s 2000 × 1000 px\./)).toBeInTheDocument();
  });

  it('adds photos dropped on the editor, and leaves a drag of anything else alone', async () => {
    renderTool();
    await screen.findByText('Add photos to start');
    const target = screen.getByLabelText('Editor panels');

    // Text or a link dragged across the page is not ours: the browser keeps its own behaviour.
    const text = createEvent.dragOver(target, { dataTransfer: { types: ['text/plain'], files: [] } });
    fireEvent(target, text);
    expect(text.defaultPrevented).toBe(false);

    // Files are. Claiming the drag means a drop does not open the photo in this tab and lose the collage.
    const over = createEvent.dragOver(target, { dataTransfer: { types: ['Files'], files: [] } });
    fireEvent(target, over);
    expect(over.defaultPrevented).toBe(true);

    const drop = createEvent.drop(target, { dataTransfer: { types: ['Files'], files: [jpeg('wide.jpg'), notes()] } });
    fireEvent(target, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(await screen.findByText('Added 1 photo.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('1 file skipped: not a picture');
    expect(screen.getByText(counter(1))).toBeInTheDocument();
  });

  it('adds a picture pasted outside a text field, and leaves a paste in a field or of other files alone', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg');
    await screen.findByText('Added 1 photo.');

    // Pasting into a number field is the field's business.
    const field = screen.getByLabelText(/^Width/);
    const inField = createEvent.paste(field, { clipboardData: { files: [jpeg('tall.jpg')] } });
    fireEvent(field, inField);
    expect(inField.defaultPrevented).toBe(false);
    // So are copied files that are not pictures.
    const text = createEvent.paste(document.body, { clipboardData: { files: [notes()] } });
    fireEvent(document.body, text);
    expect(text.defaultPrevented).toBe(false);
    expect(screen.getByText(counter(1))).toBeInTheDocument();

    const paste = createEvent.paste(document.body, { clipboardData: { files: [jpeg('tall.jpg')] } });
    fireEvent(document.body, paste);
    expect(paste.defaultPrevented).toBe(true);
    await waitFor(() => expect(screen.getByText(counter(2))).toBeInTheDocument());
  });

  it('adds nothing while the crop view is open, and still stops the browser opening a dropped file', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg');
    await screen.findByText('Added 1 photo.');
    await user.click(screen.getByRole('button', { name: /^Crop photo/ }));
    await screen.findByRole('group', { name: /^Crop view/ });

    const target = screen.getByLabelText('Editor panels');
    const drop = createEvent.drop(target, { dataTransfer: { types: ['Files'], files: [jpeg('tall.jpg')] } });
    fireEvent(target, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(screen.getByText('Finish cropping first, then add photos.')).toBeInTheDocument();
    const paste = createEvent.paste(document.body, { clipboardData: { files: [jpeg('tall.jpg')] } });
    fireEvent(document.body, paste);
    expect(paste.defaultPrevented).toBe(false);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('group', { name: /^Crop view/ })).not.toBeInTheDocument());
    expect(screen.getByText(counter(1))).toBeInTheDocument();
    expect(made).toHaveLength(1);
  });

  it('exports the picture at the chosen size, saves it under a plain name and copies it', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg', 'tall.jpg');
    await screen.findByText('Added 2 photos.');

    await user.click(screen.getByRole('tab', { name: 'Export' }));
    expect(await screen.findByText('Output: 2160 × 2160 px.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Download PNG' }));
    expect(await screen.findByText('Saved photo-collage.png (2160 × 2160 px).')).toBeInTheDocument();
    expect(mocks.exportCollage).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ format: 'png', scale: 2 }));
    expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'photo-collage.png');

    await user.click(screen.getByRole('button', { name: 'Copy PNG' }));
    expect(await screen.findByText('Copied the picture to the clipboard as a PNG.')).toBeInTheDocument();
    expect(mocks.copyImageToClipboard).toHaveBeenCalledTimes(1);
  });

  it('shows why an empty collage cannot be exported, and why a failed export did not save', async () => {
    const user = userEvent.setup();
    renderTool();
    await screen.findByText('Add photos to start');
    await user.click(screen.getByRole('tab', { name: 'Export' }));
    expect(screen.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    expect(screen.getByText('Add a photo, or show a hidden one, to export.')).toBeInTheDocument();

    await addPhotos(user, 'wide.jpg');
    await screen.findByText('Added 1 photo.');
    mocks.exportCollage.mockRejectedValueOnce(new Error('A photo is no longer in memory, so the picture was not exported. Add that photo again.'));
    await user.click(screen.getByRole('button', { name: 'Download PNG' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A photo is no longer in memory');
    expect(mocks.downloadBlob).not.toHaveBeenCalled();
  });

  it('Reset removes every photo and closes their pictures; leaving the page does the same', async () => {
    const user = userEvent.setup();
    const { unmount } = renderTool();
    await screen.findByText('Add photos to start');
    await addPhotos(user, 'wide.jpg', 'tall.jpg');
    await screen.findByText('Added 2 photos.');
    expect(made).toHaveLength(2);
    for (const picture of made) expect(picture.bitmap.close).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(await screen.findByText('Add photos to start')).toBeInTheDocument();
    expect(screen.getByText(counter(0))).toBeInTheDocument();
    for (const picture of made) expect(picture.bitmap.close).toHaveBeenCalledTimes(1);

    await addPhotos(user, 'wide.jpg');
    await screen.findByText('Added 1 photo.');
    expect(made).toHaveLength(3);
    const last = made[2];
    expect(last?.bitmap.close).not.toHaveBeenCalled();
    unmount();
    expect(last?.bitmap.close).toHaveBeenCalledTimes(1);
  });
});
