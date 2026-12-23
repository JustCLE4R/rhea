import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEIC_MESSAGE, MAX_FILE_BYTES, WORKING_SIDE } from './logic';
import { loadPhoto } from './photos';

const text = (value: string): number[] => Array.from(value, (char) => char.charCodeAt(0));
const be32 = (value: number): number[] => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const pad = (values: number[], length = 64): Uint8Array => Uint8Array.from([...values, ...new Array<number>(Math.max(0, length - values.length)).fill(0)]);

const pngHead = (width: number, height: number) => pad([0x89, ...text('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...text('IHDR'), ...be32(width), ...be32(height)]);
const jpegHead = (width: number, height: number) => pad([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3]);
const heicHead = () => pad([0, 0, 0, 24, ...text('ftyp'), ...text('heic'), 0, 0, 0, 0, ...text('mif1'), ...text('heic')]);

function fileOf(head: Uint8Array, name: string, type: string): File {
  return new File([head as BlobPart], name, { type });
}

type FakeBitmap = ImageBitmap & { close: ReturnType<typeof vi.fn> };
function bitmap(width: number, height: number): FakeBitmap {
  return { width, height, close: vi.fn() } as unknown as FakeBitmap;
}

/** A canvas that records what is drawn and answers `getImageData` with `alpha` for every pixel. */
function stubCanvas(alpha = 255) {
  const context = {
    drawImage: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4).fill(alpha) })),
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D as never);
  const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((type?: string) => `data:${type ?? 'image/png'};base64,AAAA`);
  return { context, toDataURL };
}

/** `createImageBitmap` that returns `decoded` for a file (or fails with `fails`) and a bitmap the size of the canvas for a canvas. */
function stubDecoder(decoded: ImageBitmap | { fails: unknown }) {
  const made: FakeBitmap[] = [];
  const create = vi.fn<(source: unknown, options?: unknown) => Promise<ImageBitmap>>((source) => {
    if (source instanceof HTMLCanvasElement) {
      const result = bitmap(source.width, source.height);
      made.push(result);
      return Promise.resolve(result);
    }
    return 'fails' in decoded ? Promise.reject(decoded.fails) : Promise.resolve(decoded);
  });
  vi.stubGlobal('createImageBitmap', create);
  return { create, made };
}

beforeEach(() => {
  stubCanvas();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadPhoto', () => {
  it('opens a photo upright, keeps the decoded picture when it is small enough, and names it after the file', async () => {
    const decoded = bitmap(300, 200);
    const { create } = stubDecoder(decoded);
    const result = await loadPhoto(fileOf(pngHead(300, 200), 'Beach day.png', 'image/png'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.picture.bitmap).toBe(decoded);
    expect(result.picture).toMatchObject({ width: 300, height: 200, name: 'Beach day' });
    // The camera's rotation is asked for, and nothing was copied: one decode only.
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[1]).toEqual({ imageOrientation: 'from-image' });
    expect(decoded.close).not.toHaveBeenCalled();
  });

  it('falls back to a plain decode in a browser that does not know the orientation option', async () => {
    const decoded = bitmap(300, 200);
    const create = vi.fn((_source: unknown, options?: unknown) => (options ? Promise.reject(new TypeError('not a valid enum value')) : Promise.resolve(decoded)));
    vi.stubGlobal('createImageBitmap', create);
    const result = await loadPhoto(fileOf(jpegHead(300, 200), 'a.jpg', 'image/jpeg'));
    expect(result.ok).toBe(true);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('shrinks a big photo once to the working size, closes the original and keeps only the small copy', async () => {
    const decoded = bitmap(4000, 3000);
    const { create, made } = stubDecoder(decoded);
    const result = await loadPhoto(fileOf(jpegHead(4000, 3000), 'big.jpg', 'image/jpeg'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(decoded.close).toHaveBeenCalledTimes(1);
    expect(created(made)).toEqual([[WORKING_SIDE, 1920]]);
    expect(result.picture).toMatchObject({ width: WORKING_SIDE, height: 1920 });
    expect(result.picture.bitmap).toBe(made[0]);
    // One decode of the file and one bitmap from the shrunk canvas, no more.
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('never enlarges a small photo', async () => {
    const decoded = bitmap(64, 48);
    const { create } = stubDecoder(decoded);
    const result = await loadPhoto(fileOf(pngHead(64, 48), 'tiny.png', 'image/png'));
    expect(result.ok && result.picture.width).toBe(64);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('turns a file that is not a picture away without decoding it', async () => {
    const { create } = stubDecoder(bitmap(1, 1));
    const result = await loadPhoto(fileOf(pad(text('hello, this is a note')), 'notes.png', 'image/png'));
    expect(result).toMatchObject({ ok: false, skip: { name: 'notes.png', reason: 'not-picture' } });
    expect(create).not.toHaveBeenCalled();
  });

  it('turns away a photo that is over the pixel cap from its header, before decoding', async () => {
    const { create } = stubDecoder(bitmap(1, 1));
    const result = await loadPhoto(fileOf(pngHead(9000, 9000), 'huge.png', 'image/png'));
    expect(result).toMatchObject({ ok: false, skip: { reason: 'rejected' } });
    expect(!result.ok && result.skip.message).toMatch(/81\.0 MP/);
    expect(create).not.toHaveBeenCalled();
  });

  it('turns away a file over the size cap before decoding', async () => {
    const { create } = stubDecoder(bitmap(1, 1));
    const big = new File([pngHead(100, 100) as BlobPart], 'heavy.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: MAX_FILE_BYTES + 1 });
    const result = await loadPhoto(big);
    expect(result).toMatchObject({ ok: false, skip: { reason: 'rejected' } });
    expect(create).not.toHaveBeenCalled();
  });

  it('says a HEIC photo opens only in Safari when the browser cannot decode it', async () => {
    stubDecoder({ fails: new DOMException('The source image could not be decoded.', 'InvalidStateError') });
    const result = await loadPhoto(fileOf(heicHead(), 'IMG_0001.HEIC', 'image/heic'));
    expect(result).toMatchObject({ ok: false, skip: { name: 'IMG_0001.HEIC', reason: 'decode', message: HEIC_MESSAGE } });
  });

  it('opens a HEIC photo when the browser can decode it', async () => {
    stubDecoder(bitmap(800, 600));
    const result = await loadPhoto(fileOf(heicHead(), 'IMG_0002.heic', 'image/heic'));
    expect(result.ok && result.picture.name).toBe('IMG_0002');
  });

  it('checks the size of a HEIC photo after decoding, because its header size cannot be read', async () => {
    const decoded = bitmap(9000, 6000);
    stubDecoder(decoded);
    const result = await loadPhoto(fileOf(heicHead(), 'wide.heic', 'image/heic'));
    expect(result).toMatchObject({ ok: false, skip: { reason: 'rejected' } });
    expect(decoded.close).toHaveBeenCalledTimes(1);
  });

  it('says a damaged photo could not be decoded', async () => {
    stubDecoder({ fails: new DOMException('bad', 'InvalidStateError') });
    const result = await loadPhoto(fileOf(jpegHead(300, 200), 'broken.jpg', 'image/jpeg'));
    expect(result).toMatchObject({ ok: false, skip: { reason: 'decode' } });
    expect(!result.ok && result.skip.message).toMatch(/broken\.jpg could not be decoded/);
  });

  it('closes the decoded picture and says so when the browser cannot resize it', async () => {
    const decoded = bitmap(4000, 3000);
    const create = vi.fn((source: unknown) => (source instanceof HTMLCanvasElement ? Promise.reject(new Error('out of memory')) : Promise.resolve(decoded)));
    vi.stubGlobal('createImageBitmap', create);
    const result = await loadPhoto(fileOf(jpegHead(4000, 3000), 'big.jpg', 'image/jpeg'));
    expect(result).toMatchObject({ ok: false, skip: { reason: 'decode' } });
    expect(decoded.close).toHaveBeenCalledTimes(1);
  });

  it('marks a photo with see-through pixels, and gives it a PNG thumbnail so they stay see-through', async () => {
    const { toDataURL } = stubCanvas(0);
    stubDecoder(bitmap(300, 200));
    const result = await loadPhoto(fileOf(pngHead(300, 200), 'logo.png', 'image/png'));
    expect(result.ok && result.picture.hasAlpha).toBe(true);
    expect(toDataURL).toHaveBeenCalledWith('image/png', 0.8);
    expect(result.ok && result.picture.thumb).toMatch(/^data:image\/png/);
  });

  it('gives an opaque PNG and a JPEG a JPEG thumbnail, and never scans a JPEG for see-through pixels', async () => {
    const { context, toDataURL } = stubCanvas(255);
    stubDecoder(bitmap(300, 200));
    const png = await loadPhoto(fileOf(pngHead(300, 200), 'shot.png', 'image/png'));
    expect(png.ok && png.picture.hasAlpha).toBe(false);
    expect(context.getImageData).toHaveBeenCalledTimes(1);
    const jpeg = await loadPhoto(fileOf(jpegHead(300, 200), 'shot.jpg', 'image/jpeg'));
    expect(jpeg.ok && jpeg.picture.hasAlpha).toBe(false);
    expect(context.getImageData).toHaveBeenCalledTimes(1);
    expect(toDataURL).toHaveBeenLastCalledWith('image/jpeg', 0.8);
  });

  it('makes the thumbnail small, whatever the photo size', async () => {
    const { context } = stubCanvas();
    stubDecoder(bitmap(2000, 1000));
    await loadPhoto(fileOf(pngHead(2000, 1000), 'wide.png', 'image/png'));
    const thumbCall = context.drawImage.mock.calls[0];
    expect(thumbCall?.slice(1)).toEqual([0, 0, 128, 64]);
  });

  it('still adds the photo when its thumbnail cannot be made', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null as never);
    const decoded = bitmap(300, 200);
    stubDecoder(decoded);
    const result = await loadPhoto(fileOf(pngHead(300, 200), 'a.png', 'image/png'));
    expect(result.ok).toBe(true);
    expect(result.ok && result.picture.thumb).toBe('');
  });
});

/** The sizes of the canvases `createImageBitmap` was given, as [width, height] pairs. */
function created(made: FakeBitmap[]): number[][] {
  return made.map((item) => [item.width, item.height]);
}
