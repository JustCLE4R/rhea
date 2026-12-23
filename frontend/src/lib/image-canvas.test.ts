import { afterEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_HEAD_BYTES, canCopyImage, copyImageToClipboard, decodeImageFile, encodeCanvas, readImageHead } from './image-canvas';
import type { ImageFileRules } from './image-input';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A canvas stand-in whose `toBlob` hands back what the test says. */
function fakeCanvas(blob: Blob | null) {
  const toBlob = vi.fn((callback: BlobCallback, _mime?: string, _quality?: number) => callback(blob));
  return { canvas: { width: 100, height: 50, toBlob } as unknown as HTMLCanvasElement, toBlob };
}

describe('encodeCanvas', () => {
  it('encodes in the chosen format, clamps the quality, and releases the canvas', async () => {
    const png = new Blob(['x'], { type: 'image/png' });
    const { canvas, toBlob } = fakeCanvas(png);
    await expect(encodeCanvas(canvas, 'png', 0.2)).resolves.toBe(png);
    expect(toBlob.mock.calls[0]?.[1]).toBe('image/png');
    expect(toBlob.mock.calls[0]?.[2]).toBe(0.5);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    const jpeg = fakeCanvas(new Blob(['x'], { type: 'image/jpeg' }));
    await encodeCanvas(jpeg.canvas, 'jpeg', 7);
    expect(jpeg.toBlob.mock.calls[0]?.[1]).toBe('image/jpeg');
    expect(jpeg.toBlob.mock.calls[0]?.[2]).toBe(1);
  });

  it('says so when the browser returns nothing', async () => {
    await expect(encodeCanvas(fakeCanvas(null).canvas, 'png', 1)).rejects.toThrow('could not create the picture');
  });

  it('says so when the browser silently saved another format', async () => {
    // Browsers that cannot encode WebP hand back a PNG.
    const fallback = new Blob(['x'], { type: 'image/png' });
    await expect(encodeCanvas(fakeCanvas(fallback).canvas, 'webp', 0.9)).rejects.toThrow('cannot save WebP files');
  });
});

describe('clipboard', () => {
  it('canCopyImage needs both the Clipboard API and ClipboardItem', () => {
    vi.stubGlobal('ClipboardItem', undefined);
    expect(canCopyImage()).toBe(false);
    vi.stubGlobal('ClipboardItem', vi.fn());
    vi.stubGlobal('navigator', {});
    expect(canCopyImage()).toBe(false);
    vi.stubGlobal('navigator', { clipboard: { write: vi.fn() } });
    expect(canCopyImage()).toBe(true);
  });

  it('writes a PNG, passing the blob as a promise', async () => {
    const write = vi.fn(() => Promise.resolve());
    const items: unknown[] = [];
    vi.stubGlobal('ClipboardItem', vi.fn(function (data: Record<string, Promise<Blob>>) { items.push(data); }));
    vi.stubGlobal('navigator', { clipboard: { write } });
    const blob = Promise.resolve(new Blob(['x'], { type: 'image/png' }));
    await expect(copyImageToClipboard(blob)).resolves.toEqual({ ok: true });
    expect(write).toHaveBeenCalledTimes(1);
    expect((items[0] as Record<string, unknown>)['image/png']).toBe(blob);
  });

  it('explains a missing API, a refusal and any other failure', async () => {
    vi.stubGlobal('navigator', {});
    const missing = await copyImageToClipboard(Promise.resolve(new Blob()));
    expect(missing).toMatchObject({ ok: false });
    expect(!missing.ok && missing.message).toContain('cannot copy pictures');

    vi.stubGlobal('ClipboardItem', vi.fn());
    vi.stubGlobal('navigator', { clipboard: { write: vi.fn(() => Promise.reject(new DOMException('no', 'NotAllowedError'))) } });
    const refused = await copyImageToClipboard(Promise.resolve(new Blob()));
    expect(!refused.ok && refused.message).toContain('did not allow copying');

    vi.stubGlobal('navigator', { clipboard: { write: vi.fn(() => Promise.reject(new Error('boom'))) } });
    const failed = await copyImageToClipboard(Promise.resolve(new Blob()));
    expect(!failed.ok && failed.message).toContain('Copying the picture failed');
  });
});

describe('reading and decoding an image file', () => {
  const rules: ImageFileRules = { types: ['image/png'], typeLabel: 'a PNG picture', noun: 'a picture', maxBytes: 1_000_000, maxPixels: 1_000_000 };
  const pngBytes = (width: number, height: number) => {
    const bytes = new Uint8Array(40);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(bytes.buffer).setUint32(16, width);
    new DataView(bytes.buffer).setUint32(20, height);
    return bytes;
  };
  const fileOf = (bytes: Uint8Array, name = 'a.png', type = 'image/png') => new File([bytes as BlobPart], name, { type });

  it('reads only the first bytes of a file', async () => {
    const bytes = new Uint8Array(IMAGE_HEAD_BYTES + 500).fill(7);
    const head = await readImageHead(fileOf(bytes));
    expect(head.length).toBe(IMAGE_HEAD_BYTES);
    expect(head[0]).toBe(7);
  });

  it('turns a problem found in the header into an Error before decoding anything', async () => {
    const decode = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    await expect(decodeImageFile(fileOf(pngBytes(5000, 5000)), rules)).rejects.toThrow('The limit is 1 MP');
    await expect(decodeImageFile(fileOf(pngBytes(10, 10), 'a.txt', 'text/plain'), rules)).rejects.toThrow('not a PNG picture');
    expect(decode).not.toHaveBeenCalled();
  });

  it('decodes a good file, and explains a decode failure', async () => {
    const bitmap = { width: 10, height: 10, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve(bitmap)));
    await expect(decodeImageFile(fileOf(pngBytes(10, 10)), rules)).resolves.toBe(bitmap);
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.reject(new DOMException('bad', 'InvalidStateError'))));
    await expect(decodeImageFile(fileOf(pngBytes(10, 10), 'broken.png'), rules)).rejects.toThrow('broken.png could not be decoded');
  });
});
