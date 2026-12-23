import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPainter, drawCropView, exportCollage, layerWindow } from './canvas';
import { cropViewLayout } from './crop';
import { addPhotoLayer, createDocument, effectLengths, setCustomSize, updateBackground, updateLayer, type Doc, type PhotoLayer } from './logic';
import { createPictureStore, type PictureStore } from './store';

// ---------------------------------------------------------------------------------------------
// A drawing context that records every call with the transform and the style in force at that moment
// ---------------------------------------------------------------------------------------------

type Matrix = [number, number, number, number, number, number];

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

interface Style {
  lineWidth: number;
  globalAlpha: number;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowColor: string;
  strokeStyle: unknown;
  fillStyle: unknown;
}

interface Call {
  op: string;
  args: unknown[];
  matrix: Matrix;
  style: Style;
  /** 0 for the main canvas, 1 for the scratch surface. */
  surface: number;
}

const OPS = ['beginPath', 'closePath', 'moveTo', 'lineTo', 'arcTo', 'ellipse', 'rect', 'clip', 'stroke', 'fill', 'fillRect', 'clearRect', 'drawImage'] as const;

function recordingContext(surface: number, calls: Call[]): CanvasRenderingContext2D {
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: { matrix: Matrix; style: Style }[] = [];
  const context: Style & Record<string, unknown> = {
    lineWidth: 1,
    globalAlpha: 1,
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    shadowColor: 'rgba(0, 0, 0, 0)',
    strokeStyle: '#000000',
    fillStyle: '#000000',
  };
  const snapshot = (): Style => ({
    lineWidth: context.lineWidth,
    globalAlpha: context.globalAlpha,
    shadowBlur: context.shadowBlur,
    shadowOffsetX: context.shadowOffsetX,
    shadowOffsetY: context.shadowOffsetY,
    shadowColor: context.shadowColor,
    strokeStyle: context.strokeStyle,
    fillStyle: context.fillStyle,
  });
  for (const op of OPS) {
    context[op] = (...args: unknown[]) => {
      calls.push({ op, args, matrix: [...matrix], style: snapshot(), surface });
    };
  }
  context.save = () => {
    stack.push({ matrix: [...matrix], style: snapshot() });
  };
  context.restore = () => {
    const top = stack.pop();
    if (!top) return;
    matrix = top.matrix;
    Object.assign(context, top.style);
  };
  context.setTransform = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    matrix = [a, b, c, d, e, f];
  };
  context.translate = (x: number, y: number) => {
    matrix = multiply(matrix, [1, 0, 0, 1, x, y]);
  };
  context.scale = (x: number, y: number) => {
    matrix = multiply(matrix, [x, 0, 0, y, 0, 0]);
  };
  context.rotate = (angle: number) => {
    matrix = multiply(matrix, [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]);
  };
  context.createLinearGradient = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1, addColorStop: vi.fn() });
  return context as unknown as CanvasRenderingContext2D;
}

/** Makes every canvas element the code creates draw into a recording context (surface 1); returns the log. */
function recordCanvases(): { calls: Call[]; main: CanvasRenderingContext2D } {
  const calls: Call[] = [];
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    let context = contexts.get(this);
    if (!context) {
      context = recordingContext(1, calls);
      contexts.set(this, context);
    }
    return context as never;
  });
  return { calls, main: recordingContext(0, calls) };
}

// ---------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------

function fakeBitmap(width: number, height: number): ImageBitmap {
  const bitmap = {
    width,
    height,
    close() {
      bitmap.width = 0;
      bitmap.height = 0;
    },
  };
  return bitmap as unknown as ImageBitmap;
}

function storeWithPhoto(width = 2000, height = 1000): PictureStore {
  const store = createPictureStore();
  store.add({ bitmap: fakeBitmap(width, height), width, height, name: 'photo', hasAlpha: false, thumb: '' });
  return store;
}

function docWith(patch: Partial<PhotoLayer> = {}): { doc: Doc; id: string } {
  const added = addPhotoLayer(createDocument(), { photoId: 'p1', name: 'photo', width: 2000, height: 1000 });
  if (added.id === null) throw new Error('could not add the photo');
  return { doc: updateLayer(added.doc, added.id, { x: 100, y: -50, width: 400, rotation: 0, ...patch }), id: added.id };
}

function draw(doc: Doc, store: PictureStore, scale: number, flatten: string | null = null): Call[] {
  const { calls, main } = recordCanvases();
  const painter = createPainter();
  painter.draw(main, doc, store, { scale, flatten });
  painter.release();
  return calls;
}

const of = (calls: Call[], op: string, surface?: number) => calls.filter((call) => call.op === op && (surface === undefined || call.surface === surface));
/** How much the transform in force enlarges a length. */
const grow = (matrix: Matrix): number => Math.hypot(matrix[0], matrix[1]);
const point = (matrix: Matrix, x: number, y: number) => ({ x: matrix[0] * x + matrix[2] * y + matrix[4], y: matrix[1] * x + matrix[3] * y + matrix[5] });

let blobSizes: { width: number; height: number; type: string }[] = [];

beforeEach(() => {
  blobSizes = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback: BlobCallback, type?: string) {
    blobSizes.push({ width: this.width, height: this.height, type: type ?? 'image/png' });
    callback(new Blob(['x'], { type: type ?? 'image/png' }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------

describe('drawing a collage', () => {
  it('clears, fills the background, then draws each photo in the layer order', () => {
    const { doc } = docWith();
    const calls = draw(doc, storeWithPhoto(), 1);
    expect(calls[0]).toMatchObject({ op: 'clearRect', args: [0, 0, 1080, 1080] });
    const background = of(calls, 'fillRect')[0];
    expect(background?.style.fillStyle).toBe('#ffffff');
    expect(background?.args).toEqual([0, 0, 1080, 1080]);
    expect(of(calls, 'drawImage')).toHaveLength(1);
  });

  it('fills a gradient background along the angle, and leaves a transparent one empty', () => {
    const { doc } = docWith();
    const gradient = draw(updateBackground(doc, { kind: 'gradient', from: '#ff0000', to: '#0000ff', angle: 90 }), storeWithPhoto(), 1);
    const fill = of(gradient, 'fillRect')[0];
    expect(fill?.style.fillStyle).toMatchObject({ x0: 0, x1: 1080 });
    const transparent = draw(updateBackground(doc, { kind: 'transparent' }), storeWithPhoto(), 1);
    expect(of(transparent, 'fillRect')).toHaveLength(0);
  });

  it('fills the whole picture first when it is flattened (JPEG), before the background', () => {
    const { doc } = docWith();
    const calls = draw(doc, storeWithPhoto(), 2, '#123456');
    const first = of(calls, 'fillRect')[0];
    expect(first?.style.fillStyle).toBe('#123456');
    expect(first?.args).toEqual([0, 0, 2160, 2160]);
    expect(first?.matrix).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it('draws the cropped part of the photo into the frame, at the layer position, clipped to its shape', () => {
    const { doc } = docWith({ crop: { x: 500, y: 250, width: 1000, height: 500 } });
    const calls = draw(doc, storeWithPhoto(), 1);
    const image = of(calls, 'drawImage')[0];
    expect(image?.args.slice(1)).toEqual([500, 250, 1000, 500, -200, -100, 400, 200]);
    // The frame's centre is the canvas centre plus the layer's offset (D50).
    expect(point(image?.matrix ?? [1, 0, 0, 1, 0, 0], 0, 0)).toEqual({ x: 640, y: 490 });
    const clip = calls.findIndex((call) => call.op === 'clip');
    expect(clip).toBeGreaterThan(-1);
    expect(clip).toBeLessThan(calls.findIndex((call) => call.op === 'drawImage'));
  });

  it('turns the frame clockwise by the rotation', () => {
    const { doc } = docWith({ rotation: 90 });
    const image = of(draw(doc, storeWithPhoto(), 1), 'drawImage')[0];
    // A point to the right of the centre in the frame's own axes lands below it on the canvas.
    const right = point(image?.matrix ?? [1, 0, 0, 1, 0, 0], 100, 0);
    expect(right.x).toBeCloseTo(640, 9);
    expect(right.y).toBeCloseTo(590, 9);
  });

  it('mirrors the photo, not the frame, when it is flipped', () => {
    const { doc } = docWith({ flipX: true });
    const image = of(draw(doc, storeWithPhoto(), 1), 'drawImage')[0];
    expect(image?.matrix[0]).toBeLessThan(0);
    expect(of(draw(docWith().doc, storeWithPhoto(), 1), 'drawImage')[0]?.matrix[0]).toBeGreaterThan(0);
  });

  it('draws the shapes: a rectangle, rounded corners and an ellipse', () => {
    const rect = draw(docWith().doc, storeWithPhoto(), 1);
    expect(of(rect, 'rect')).toHaveLength(1);
    const rounded = draw(docWith({ shape: 'rounded', radius: 40 }).doc, storeWithPhoto(), 1);
    expect(of(rounded, 'arcTo')).toHaveLength(4);
    const ellipse = draw(docWith({ shape: 'ellipse' }).doc, storeWithPhoto(), 1);
    expect(of(ellipse, 'ellipse')).toHaveLength(1);
  });

  it('keeps a rounded corner inside half the shorter side', () => {
    const { doc } = docWith({ shape: 'rounded', radius: 5000 });
    const arc = of(draw(doc, storeWithPhoto(), 1), 'arcTo')[0];
    expect(arc?.args[4]).toBe(100);
  });

  it('draws the border inside the shape: a stroke twice as wide, after the photo', () => {
    const { doc } = docWith({ border: { width: 10, color: '#ff0000' } });
    const calls = draw(doc, storeWithPhoto(), 1);
    const stroke = of(calls, 'stroke')[0];
    expect(stroke?.style.lineWidth).toBe(20);
    expect(stroke?.style.strokeStyle).toBe('#ff0000');
    expect(calls.indexOf(stroke as Call)).toBeGreaterThan(calls.findIndex((call) => call.op === 'drawImage'));
    expect(of(draw(docWith().doc, storeWithPhoto(), 1), 'stroke')).toHaveLength(0);
  });

  it('draws a plain photo straight onto the canvas, without a scratch surface', () => {
    const calls = draw(docWith().doc, storeWithPhoto(), 1);
    expect(of(calls, 'drawImage')[0]?.surface).toBe(0);
    expect(calls.some((call) => call.surface === 1)).toBe(false);
  });

  it('draws a faded photo opaque on a scratch surface, then copies it with the opacity, as one shape', () => {
    const { doc } = docWith({ opacity: 40, border: { width: 6, color: '#00ff00' }, shadow: { enabled: true, color: '#000000', blur: 10, offsetX: 4, offsetY: 6 } });
    const calls = draw(doc, storeWithPhoto(), 1);
    const photo = of(calls, 'drawImage', 1)[0];
    expect(photo?.style.globalAlpha).toBe(1);
    expect(of(calls, 'stroke', 1)[0]?.style.globalAlpha).toBe(1);
    const copy = of(calls, 'drawImage', 0)[0];
    expect(copy?.args[0]).toBeInstanceOf(HTMLCanvasElement);
    expect(copy?.style.globalAlpha).toBeCloseTo(0.4, 9);
    // The copy is at whole pixels with no transform, so nothing is resampled.
    expect(copy?.matrix).toEqual([1, 0, 0, 1, 0, 0]);
    expect(Number.isInteger(copy?.args[5])).toBe(true);
    expect(Number.isInteger(copy?.args[6])).toBe(true);
  });

  it('casts the shadow from the copy of the scratch surface, so it follows the photo’s real shape', () => {
    const { doc } = docWith({ shadow: { enabled: true, color: '#112233', blur: 20, offsetX: 10, offsetY: 12 } });
    const copy = of(draw(doc, storeWithPhoto(), 1), 'drawImage', 0)[0];
    expect(copy?.style).toMatchObject({ shadowColor: '#112233', shadowBlur: 20, shadowOffsetX: 10, shadowOffsetY: 12, globalAlpha: 1 });
  });

  it('puts no shadow on the main canvas for photos without one, and does not leak it to the next photo', () => {
    const { doc } = docWith({ shadow: { enabled: true, color: '#000000', blur: 20, offsetX: 10, offsetY: 12 } });
    const second = addPhotoLayer(doc, { photoId: 'p1', name: 'two', width: 2000, height: 1000 });
    const calls = draw(second.doc, storeWithPhoto(), 1);
    const direct = of(calls, 'drawImage', 0);
    expect(direct).toHaveLength(2);
    expect(direct[1]?.style.shadowBlur).toBe(0);
    expect(direct[1]?.style.globalAlpha).toBe(1);
  });

  it('skips hidden photos and photos whose picture was released', () => {
    const store = storeWithPhoto();
    const { doc, id } = docWith();
    expect(of(draw(updateLayer(doc, id, { hidden: true }), store, 1), 'drawImage')).toHaveLength(0);
    store.retainOnly(new Set());
    expect(of(draw(doc, store, 1), 'drawImage')).toHaveLength(0);
    const empty = createPictureStore();
    expect(of(draw(doc, empty, 1), 'drawImage')).toHaveLength(0);
  });

  it('skips a faded photo that is entirely off the canvas', () => {
    const { doc } = docWith({ opacity: 50, x: 5000, y: 0 });
    expect(of(draw(doc, storeWithPhoto(), 1), 'drawImage')).toHaveLength(0);
  });

  it('frees the scratch surface when released', () => {
    const { doc } = docWith({ opacity: 50 });
    const { main } = recordCanvases();
    const created: HTMLCanvasElement[] = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      const element = create(tag, options);
      if (element instanceof HTMLCanvasElement) created.push(element);
      return element;
    });
    const painter = createPainter();
    painter.draw(main, doc, storeWithPhoto(), { scale: 1 });
    expect(created).toHaveLength(1);
    expect(created[0]?.width).toBeGreaterThan(0);
    painter.release();
    expect(created[0]?.width).toBe(0);
    painter.release();
  });
});

// ---------------------------------------------------------------------------------------------
// The scale rule: a 3× export is the preview, only sharper
// ---------------------------------------------------------------------------------------------

describe('the scale rule', () => {
  const styled = () =>
    docWith({
      shape: 'rounded',
      radius: 40,
      rotation: 30,
      opacity: 80,
      border: { width: 6, color: '#ffffff' },
      shadow: { enabled: true, color: '#000000', blur: 20, offsetX: 10, offsetY: 12 },
    });

  function measure(scale: number) {
    const { doc, id } = styled();
    const calls = draw(doc, storeWithPhoto(), scale);
    const stroke = of(calls, 'stroke', 1)[0];
    const arc = of(calls, 'arcTo', 1)[0];
    const copy = of(calls, 'drawImage', 0)[0];
    const image = of(calls, 'drawImage', 1)[0];
    if (!stroke || !arc || !copy || !image) throw new Error('a drawing call is missing');
    const layer = doc.layers.find((item) => item.id === id);
    if (!layer) throw new Error('layer missing');
    const corner = point(image.matrix, -layer.width / 2, -layer.height / 2);
    const far = point(image.matrix, layer.width / 2, layer.height / 2);
    return {
      layer,
      // What the context really draws, in device pixels: a length times the transform's growth, a shadow as it is.
      border: stroke.style.lineWidth * grow(stroke.matrix) / 2,
      radius: Number(arc.args[4]) * grow(arc.matrix),
      shadowBlur: copy.style.shadowBlur,
      shadowOffsetX: copy.style.shadowOffsetX,
      shadowOffsetY: copy.style.shadowOffsetY,
      diagonal: Math.hypot(far.x - corner.x, far.y - corner.y),
    };
  }

  it('draws the border, corner radius, shadow and frame three times as large at 3× as at 1×', () => {
    const one = measure(1);
    const three = measure(3);
    expect(one.border).toBeCloseTo(6, 9);
    expect(three.border).toBeCloseTo(18, 9);
    expect(three.radius).toBeCloseTo(one.radius * 3, 9);
    expect(three.shadowBlur).toBeCloseTo(one.shadowBlur * 3, 9);
    expect(three.shadowOffsetX).toBeCloseTo(one.shadowOffsetX * 3, 9);
    expect(three.shadowOffsetY).toBeCloseTo(one.shadowOffsetY * 3, 9);
    expect(three.diagonal).toBeCloseTo(one.diagonal * 3, 9);
  });

  it('draws exactly the device lengths effectLengths promises, at every export scale', () => {
    for (const scale of [0.5, 1, 2, 3]) {
      const measured = measure(scale);
      const promised = effectLengths(measured.layer, scale);
      expect(measured.border).toBeCloseTo(promised.border, 9);
      expect(measured.radius).toBeCloseTo(promised.radius, 9);
      expect(measured.shadowBlur).toBeCloseTo(promised.shadowBlur, 9);
      expect(measured.shadowOffsetX).toBeCloseTo(promised.shadowOffsetX, 9);
      expect(measured.shadowOffsetY).toBeCloseTo(promised.shadowOffsetY, 9);
    }
  });

  it('draws the same layout at every scale: the frame centre is the scaled canvas centre plus the scaled offset', () => {
    for (const scale of [1, 2, 3]) {
      const { doc } = docWith();
      const image = of(draw(doc, storeWithPhoto(), scale), 'drawImage')[0];
      const centre = point(image?.matrix ?? [1, 0, 0, 1, 0, 0], 0, 0);
      expect(centre.x).toBeCloseTo(640 * scale, 9);
      expect(centre.y).toBeCloseTo(490 * scale, 9);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The scratch window
// ---------------------------------------------------------------------------------------------

describe('layerWindow', () => {
  const bounds = { minX: 100, minY: 50, maxX: 300, maxY: 250 };

  it('is the layer’s bounds with a pixel to spare', () => {
    expect(layerWindow(bounds, 1000, 1000, 0)).toEqual({ left: 99, top: 49, width: 202, height: 202 });
  });

  it('is cut at the canvas edge when nothing can fall back onto the canvas', () => {
    expect(layerWindow({ minX: -500, minY: -500, maxX: 300, maxY: 250 }, 1000, 1000, 0)).toEqual({ left: 0, top: 0, width: 301, height: 251 });
  });

  it('reaches past the canvas edge as far as a shadow can reach back', () => {
    expect(layerWindow({ minX: -500, minY: -500, maxX: 300, maxY: 250 }, 1000, 1000, 100)).toEqual({ left: -100, top: -100, width: 401, height: 351 });
    expect(layerWindow({ minX: 800, minY: 900, maxX: 4000, maxY: 5000 }, 1000, 1000, 50)).toEqual({ left: 799, top: 899, width: 251, height: 151 });
  });

  it('is null for a layer nothing of which can show', () => {
    expect(layerWindow({ minX: -300, minY: 0, maxX: -10, maxY: 100 }, 1000, 1000, 0)).toBeNull();
    expect(layerWindow({ minX: 1200, minY: 0, maxX: 1500, maxY: 100 }, 1000, 1000, 100)).toBeNull();
    expect(layerWindow({ minX: Number.NaN, minY: 0, maxX: 10, maxY: 10 }, 1000, 1000, 0)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// The crop view
// ---------------------------------------------------------------------------------------------

describe('drawCropView', () => {
  it('draws the photo dimmed, then the part in the window at full brightness', () => {
    const { calls, main } = recordCanvases();
    const bitmap = fakeBitmap(4000, 3000);
    const layout = cropViewLayout({ width: 4000, height: 3000 }, { x: 1000, y: 750, width: 2000, height: 1500 }, { width: 800, height: 600 });
    drawCropView(main, bitmap, layout, { width: 800, height: 600 }, 2);
    expect(of(calls, 'drawImage')).toHaveLength(2);
    expect(of(calls, 'drawImage')[0]?.matrix).toEqual([2, 0, 0, 2, 0, 0]);
    expect(of(calls, 'fillRect')[0]?.style.fillStyle).toBe('rgba(0, 0, 0, 0.6)');
    const rect = of(calls, 'rect')[0];
    expect(rect?.args).toEqual([layout.window.x, layout.window.y, layout.window.width, layout.window.height]);
    const clipAt = calls.findIndex((call) => call.op === 'clip');
    expect(clipAt).toBeGreaterThan(calls.findIndex((call) => call.op === 'fillRect'));
    expect(clipAt).toBeLessThan(calls.map((call) => call.op).lastIndexOf('drawImage'));
  });

  it('draws nothing but a clear for a released picture', () => {
    const { calls, main } = recordCanvases();
    const bitmap = fakeBitmap(100, 100);
    bitmap.close();
    const layout = cropViewLayout({ width: 100, height: 100 }, { x: 0, y: 0, width: 100, height: 100 }, { width: 200, height: 200 });
    drawCropView(main, bitmap, layout, { width: 200, height: 200 }, 1);
    expect(of(calls, 'drawImage')).toHaveLength(0);
    expect(of(calls, 'clearRect')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------

describe('exportCollage', () => {
  const options = { format: 'png', scale: 1, quality: 0.92, jpegBackground: '#abcdef' } as const;

  it('renders at the export scale and encodes the picture, then releases the canvas', async () => {
    const { calls } = recordCanvases();
    const { doc } = docWith();
    const blob = await exportCollage(doc, storeWithPhoto(), { ...options, scale: 3 });
    expect(blob.type).toBe('image/png');
    expect(blobSizes).toEqual([{ width: 3240, height: 3240, type: 'image/png' }]);
    expect(of(calls, 'clearRect', 1)[0]?.args).toEqual([0, 0, 3240, 3240]);
  });

  it('flattens a JPEG onto the chosen colour, and leaves PNG and WebP transparent', async () => {
    const { doc } = docWith();
    const jpeg = recordCanvases();
    await exportCollage(doc, storeWithPhoto(), { ...options, format: 'jpeg' });
    expect(of(jpeg.calls, 'fillRect', 1)[0]?.style.fillStyle).toBe('#abcdef');
    const png = recordCanvases();
    await exportCollage(updateBackground(doc, { kind: 'transparent' }), storeWithPhoto(), options);
    expect(of(png.calls, 'fillRect', 1)).toHaveLength(0);
    expect(blobSizes.map((entry) => entry.type)).toEqual(['image/jpeg', 'image/png']);
  });

  it('says plainly when the picture would be too large', async () => {
    recordCanvases();
    const { doc } = docWith();
    const big = setCustomSize(doc, 8192, 8192);
    await expect(exportCollage(big, storeWithPhoto(), options)).rejects.toThrow(/At 1× the picture would be 8192 × 8192 px/);
    expect(blobSizes).toHaveLength(0);
  });

  it('refuses to export when a visible photo is no longer in memory', async () => {
    recordCanvases();
    const { doc } = docWith();
    await expect(exportCollage(doc, createPictureStore(), options)).rejects.toThrow(/no longer in memory/);
    const store = storeWithPhoto();
    store.retainOnly(new Set());
    await expect(exportCollage(doc, store, options)).rejects.toThrow(/no longer in memory/);
  });

  it('does not mind a photo that is hidden and no longer in memory', async () => {
    recordCanvases();
    const { doc, id } = docWith();
    await expect(exportCollage(updateLayer(doc, id, { hidden: true }), createPictureStore(), options)).resolves.toBeInstanceOf(Blob);
  });

  it('says so when the browser cannot save the format', async () => {
    recordCanvases();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback: BlobCallback) => {
      callback(new Blob(['x'], { type: 'image/png' }));
    });
    const { doc } = docWith();
    await expect(exportCollage(doc, storeWithPhoto(), { ...options, format: 'webp' })).rejects.toThrow(/cannot save WebP/);
  });
});
