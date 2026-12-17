import { deflateSync } from 'node:zlib';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  drawObject,
} from 'pdf-lib';
import type { PDFRef } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { compressKeepText, type ImageCodec, type ImageSource } from './keep-text';
import { PRESETS } from './logic';

const noYield = () => Promise.resolve();
const SETTINGS = { dpi: 50, quality: 60 };
const LINK_URL = 'https://example.com/keep-me';
const TEXT = 'Hello compressor';

/** Deterministic pseudo-random bytes, so deflate can't shrink them. */
function noise(length: number, seed = 1): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length);
  let s = seed;
  for (let i = 0; i < length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out[i] = s >> 16;
  }
  return out;
}

function jpegOfSize(n: number): Uint8Array {
  const out = new Uint8Array(n);
  out[0] = 0xff;
  out[1] = 0xd8;
  return out;
}

interface Recorded {
  source: ImageSource;
  target: { width: number; height: number };
  quality: number;
}

/** Codec that answers with a JPEG whose size comes from `sizeFor`, and records its calls. */
function fakeCodec(sizeFor: (s: ImageSource) => number | null): { codec: ImageCodec; calls: Recorded[] } {
  const calls: Recorded[] = [];
  return {
    calls,
    codec: {
      reencode: (source, target, quality) => {
        calls.push({ source, target, quality });
        const n = sizeFor(source);
        return Promise.resolve(n === null ? null : jpegOfSize(n));
      },
    },
  };
}

interface Fixture {
  bytes: Uint8Array;
  big: PDFRef;
  small: PDFRef;
  cmyk: PDFRef;
  stencil: PDFRef;
  predicted: PDFRef;
  predictedRaw: Uint8Array;
}

/** A one-page PDF with text, a link, a bookmark, a form field and several kinds of image. */
async function buildFixture(): Promise<Fixture> {
  const doc = await PDFDocument.create();
  doc.setTitle('Secret title');
  doc.setAuthor('Someone');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText(TEXT, { x: 50, y: 780, size: 18, font });

  const ctx = doc.context;
  const N = PDFName.of;
  const rawImage = (
    w: number,
    h: number,
    colorSpace: string,
    bytes: Uint8Array,
    extra: Record<string, unknown> = {},
  ) =>
    ctx.register(
      PDFRawStream.of(
        ctx.obj({
          Type: 'XObject',
          Subtype: 'Image',
          Width: w,
          Height: h,
          ColorSpace: colorSpace,
          BitsPerComponent: 8,
          ...extra,
        }) as PDFDict,
        bytes,
      ),
    );

  const big = rawImage(1200, 800, 'DeviceRGB', noise(1200 * 800 * 3)); // raw, uncompressed
  const small = rawImage(64, 64, 'DeviceRGB', noise(64 * 64 * 3, 7)); // eligible, but won't shrink
  const cmyk = rawImage(90, 90, 'DeviceCMYK', noise(90 * 90 * 4, 3));
  const stencil = ctx.register(
    PDFRawStream.of(
      ctx.obj({
        Type: 'XObject',
        Subtype: 'Image',
        Width: 200,
        Height: 200,
        ImageMask: true,
        BitsPerComponent: 1,
      }) as PDFDict,
      noise(5000, 9),
    ),
  );

  // A gray image stored Flate + PNG "Sub" predictor, as many PNG-derived PDFs are.
  const gw = 100;
  const gh = 60;
  const predictedRaw = noise(gw * gh, 11);
  const filtered = new Uint8Array(gh * (gw + 1));
  for (let r = 0; r < gh; r++) {
    filtered[r * (gw + 1)] = 1;
    for (let i = 0; i < gw; i++) {
      const left = i > 0 ? (predictedRaw[r * gw + i - 1] ?? 0) : 0;
      filtered[r * (gw + 1) + 1 + i] = ((predictedRaw[r * gw + i] ?? 0) - left) & 255;
    }
  }
  const predicted = rawImage(gw, gh, 'DeviceGray', deflateSync(filtered), {
    Filter: 'FlateDecode',
    DecodeParms: { Predictor: 15, Colors: 1, BitsPerComponent: 8, Columns: gw },
  });

  const names: [string, PDFRef][] = [
    ['Big', big],
    ['Small', small],
    ['Cmyk', cmyk],
    ['Stencil', stencil],
    ['Pred', predicted],
  ];
  for (const [name, ref] of names) page.node.setXObject(N(name), ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(300, 0, 0, 200, 50, 500),
    drawObject('Big'),
    popGraphicsState(),
  );

  // Link annotation.
  const link = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [50, 770, 250, 800],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(LINK_URL) },
    }),
  );
  page.node.addAnnot(link);

  // Bookmark.
  const outlines = ctx.nextRef();
  const item = ctx.register(
    ctx.obj({
      Title: PDFString.of('Chapter one'),
      Parent: outlines,
      Dest: [page.ref, 'Fit'],
    }),
  );
  ctx.assign(outlines, ctx.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
  doc.catalog.set(N('Outlines'), outlines);

  // Form field.
  const form = doc.getForm();
  form.createTextField('customer').addToPage(page, { x: 50, y: 400, width: 200, height: 24 });

  return {
    bytes: await doc.save(),
    big,
    small,
    cmyk,
    stencil,
    predicted,
    predictedRaw,
  };
}

function streamOf(doc: PDFDocument, ref: PDFRef): PDFRawStream {
  const obj = doc.context.lookup(ref);
  if (!(obj instanceof PDFRawStream)) throw new Error(`object ${ref.toString()} is not a stream`);
  return obj;
}

function pageContent(doc: PDFDocument): string {
  const page = doc.getPage(0);
  const contents = page.node.Contents();
  const parts: Uint8Array[] = [];
  const add = (obj: unknown) => {
    if (obj instanceof PDFRawStream) parts.push(decodePDFRawStream(obj).decode());
  };
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) add(contents.lookup(i));
  } else {
    add(contents);
  }
  return parts.map((p) => Buffer.from(p).toString('latin1')).join('\n');
}

async function run(
  bytes: Uint8Array,
  codec: ImageCodec,
  over: { removeMetadata?: boolean; signal?: AbortSignal; name?: string } = {},
) {
  return compressKeepText(bytes, over.name ?? 'doc.pdf', {
    settings: SETTINGS,
    removeMetadata: over.removeMetadata ?? false,
    codec,
    yieldToUi: noYield,
    ...(over.signal ? { signal: over.signal } : {}),
  });
}

describe('Keep text round trip', () => {
  it('shrinks the big image and leaves text, link, bookmark and form intact', async () => {
    const fx = await buildFixture();
    const before = await PDFDocument.load(fx.bytes);
    const textBefore = pageContent(before);
    expect(textBefore.toLowerCase()).toContain(
      Buffer.from(TEXT, 'latin1').toString('hex').toLowerCase().slice(0, 12),
    );

    const { codec, calls } = fakeCodec((s) => (s.kind === 'raw' && s.width === 1200 ? 20_000 : 90_000));
    const out = await run(fx.bytes, codec);

    expect(out.error).toBeNull();
    expect(out.bytes).not.toBeNull();
    expect(out.bytes?.byteLength ?? Infinity).toBeLessThan(fx.bytes.byteLength / 10);
    expect(out.pageCount).toBe(1);
    expect(out.imagesFound).toBe(5);

    const after = await PDFDocument.load(out.bytes ?? new Uint8Array());
    // Text: the page's own content stream is byte-for-byte the same.
    expect(pageContent(after)).toBe(textBefore);

    // Link annotation still there, still pointing at the same URL.
    const annots = after.getPage(0).node.Annots();
    expect(annots).toBeInstanceOf(PDFArray);
    const uris: string[] = [];
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const annot = annots?.lookup(i);
      if (!(annot instanceof PDFDict) || annot.get(PDFName.of('Subtype')) !== PDFName.of('Link')) continue;
      const action = annot.lookup(PDFName.of('A'), PDFDict);
      uris.push(action.lookup(PDFName.of('URI'), PDFString).decodeText());
    }
    expect(uris).toEqual([LINK_URL]);

    // Bookmark and form field survive.
    const outlines = after.catalog.lookup(PDFName.of('Outlines'), PDFDict);
    const first = outlines.lookup(PDFName.of('First'), PDFDict);
    expect(first.lookup(PDFName.of('Title'), PDFString).decodeText()).toBe('Chapter one');
    expect(after.getForm().getTextField('customer')).toBeDefined();

    // The big image became a smaller JPEG at the capped size; the original object id is kept.
    const big = streamOf(after, fx.big);
    expect(big.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'));
    expect(big.contents.byteLength).toBe(20_000);
    expect(big.dict.lookup(PDFName.of('BitsPerComponent'), PDFNumber).asNumber()).toBe(8);
    expect(big.dict.get(PDFName.of('ColorSpace'))).toBe(PDFName.of('DeviceRGB'));
    const w = big.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber();
    const h = big.dict.lookup(PDFName.of('Height'), PDFNumber).asNumber();
    expect(Math.max(w, h)).toBe(Math.round((SETTINGS.dpi * 842) / 72));
    expect(Math.abs(w / h - 1200 / 800)).toBeLessThan(0.01);

    // The codec was asked for that size and the preset quality as a fraction.
    const bigCall = calls.find((c) => c.source.kind === 'raw' && c.source.width === 1200);
    expect(bigCall?.target).toMatchObject({ width: w, height: h });
    expect(bigCall?.quality).toBeCloseTo(0.6);
  });

  it('keeps an image whose new version is not smaller, and counts it', async () => {
    const fx = await buildFixture();
    const { codec } = fakeCodec((s) => (s.kind === 'raw' && s.width === 1200 ? 20_000 : 90_000));
    const out = await run(fx.bytes, codec);
    const after = await PDFDocument.load(out.bytes ?? new Uint8Array());
    const small = streamOf(after, fx.small);
    expect(small.dict.get(PDFName.of('Filter'))).toBeUndefined();
    expect(small.contents.byteLength).toBe(64 * 64 * 3);
    // Big and the predicted gray image are eligible; Small stays; CMYK and the stencil are skipped.
    expect(out.imagesChanged).toBe(1);
    expect(out.skipped).toEqual({ 'colour-space': 1, 'image-mask': 1 });
  });

  it('leaves CMYK and stencil images exactly as they were', async () => {
    const fx = await buildFixture();
    const { codec, calls } = fakeCodec(() => 100);
    const out = await run(fx.bytes, codec);
    const before = await PDFDocument.load(fx.bytes);
    const after = await PDFDocument.load(out.bytes ?? new Uint8Array());
    for (const ref of [fx.cmyk, fx.stencil]) {
      expect(Buffer.from(streamOf(after, ref).contents).equals(Buffer.from(streamOf(before, ref).contents))).toBe(
        true,
      );
    }
    expect(calls.every((c) => c.source.kind === 'raw' && c.source.width !== 90 && c.source.width !== 200)).toBe(
      true,
    );
  });

  it('undoes the PNG predictor before handing samples to the codec, and stores gray as RGB', async () => {
    const fx = await buildFixture();
    const { codec, calls } = fakeCodec(() => 100);
    const out = await run(fx.bytes, codec);
    const call = calls.find((c) => c.source.kind === 'raw' && c.source.channels === 1);
    expect(call).toBeDefined();
    if (call?.source.kind !== 'raw') throw new Error('expected a raw source');
    expect(Buffer.from(call.source.data.subarray(0, 100 * 60)).equals(Buffer.from(fx.predictedRaw))).toBe(true);

    const after = await PDFDocument.load(out.bytes ?? new Uint8Array());
    const gray = streamOf(after, fx.predicted);
    expect(gray.dict.get(PDFName.of('ColorSpace'))).toBe(PDFName.of('DeviceRGB'));
    expect(gray.dict.get(PDFName.of('DecodeParms'))).toBeUndefined();
  });

  it('keeps metadata by default and drops it on request', async () => {
    const fx = await buildFixture();
    const { codec } = fakeCodec(() => 100);

    const kept = await run(fx.bytes, codec);
    expect((await PDFDocument.load(kept.bytes ?? new Uint8Array())).getTitle()).toBe('Secret title');
    expect(kept.metadataRemoved).toBe(false);

    const dropped = await run(fx.bytes, codec, { removeMetadata: true });
    const doc = await PDFDocument.load(dropped.bytes ?? new Uint8Array(), { updateMetadata: false });
    expect(doc.getTitle()).toBeUndefined();
    expect(doc.getAuthor()).toBeUndefined();
    expect(dropped.metadataRemoved).toBe(true);
  });

  it('treats a codec that fails as an unreadable image, not a crash', async () => {
    const fx = await buildFixture();
    const { codec } = fakeCodec(() => null);
    const out = await run(fx.bytes, codec);
    expect(out.error).toBeNull();
    expect(out.imagesChanged).toBe(0);
    expect(out.skipped.unreadable).toBe(3);
  });

  it('reports a PDF without images honestly', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('just text', { x: 10, y: 10 });
    const { codec, calls } = fakeCodec(() => 10);
    const out = await run(await doc.save(), codec);
    expect(out.error).toBeNull();
    expect(out.imagesFound).toBe(0);
    expect(out.imagesChanged).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('reports progress for every image', async () => {
    const fx = await buildFixture();
    const { codec } = fakeCodec(() => 100);
    const seen: [number, number][] = [];
    await compressKeepText(fx.bytes, 'doc.pdf', {
      settings: PRESETS.balanced,
      removeMetadata: false,
      codec,
      yieldToUi: noYield,
      onProgress: (d, t) => seen.push([d, t]),
    });
    expect(seen[0]).toEqual([0, 5]);
    expect(seen.at(-1)).toEqual([5, 5]);
  });
});

describe('Keep text failures', () => {
  const { codec } = fakeCodec(() => 10);

  it('refuses empty, non-PDF and damaged files with plain messages', async () => {
    expect((await run(new Uint8Array(), codec)).error).toMatch(/empty/);
    expect((await run(new TextEncoder().encode('hello world'), codec)).error).toMatch(/not a PDF/);
    const damaged = await run(new TextEncoder().encode('%PDF-1.4\nthis is not really a pdf at all'), codec);
    expect(damaged.error).toMatch(/damaged/);
    expect(damaged.bytes).toBeNull();
  });

  it('names an encrypted PDF as password-protected', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    doc.context.trailerInfo.Encrypt = doc.context.register(
      doc.context.obj({ Filter: 'Standard', V: 1, R: 2, P: -4 }),
    );
    const encrypted = await doc.save();
    const out = await run(encrypted, codec);
    expect(out.error).toMatch(/password-protected/);
    expect(out.bytes).toBeNull();
  });

  it('stops at once when already cancelled', async () => {
    const fx = await buildFixture();
    const controller = new AbortController();
    controller.abort();
    const out = await run(fx.bytes, codec, { signal: controller.signal });
    expect(out.cancelled).toBe(true);
    expect(out.bytes).toBeNull();
  });

  it('stops between images when cancelled mid-run', async () => {
    const fx = await buildFixture();
    const controller = new AbortController();
    let calls = 0;
    const cancelling: ImageCodec = {
      reencode: () => {
        calls += 1;
        controller.abort();
        return Promise.resolve(jpegOfSize(100));
      },
    };
    const out = await run(fx.bytes, cancelling, { signal: controller.signal });
    expect(out.cancelled).toBe(true);
    expect(out.bytes).toBeNull();
    expect(calls).toBe(1);
  });
});
