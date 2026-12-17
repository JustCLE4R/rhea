/**
 * "Keep text" mode: find the images inside a PDF, re-encode the ones that can be redone
 * faithfully as smaller JPEGs, and repack the file. Every other object (text, fonts, links,
 * bookmarks, form fields) is left exactly as it was, because the document is edited in place
 * with pdf-lib rather than rebuilt.
 */
import type { PDFDict, PDFRawStream, PDFRef } from 'pdf-lib';
import {
  MAX_PDF_FILE_BYTES,
  checkInputFile,
  classifyImage,
  describeLoadError,
  keepIfSmaller,
  maxLongSidePx,
  readJpegInfo,
  targetImageSize,
  undoPngPredictor,
  type ImageColour,
  type ImageFilter,
  type ImageInfo,
  type QualitySettings,
  type SkipCounts,
  type SkipReason,
} from './logic';

export { MAX_PDF_FILE_BYTES };

/** What the browser codec is asked to re-encode. */
export type ImageSource =
  | { kind: 'jpeg'; bytes: Uint8Array }
  | { kind: 'raw'; width: number; height: number; channels: 1 | 3; data: Uint8Array };

/** Decodes `source`, scales it to `target` and returns JPEG bytes (null when it can't). */
export interface ImageCodec {
  reencode(
    source: ImageSource,
    target: { width: number; height: number },
    quality: number,
  ): Promise<Uint8Array | null>;
}

export interface KeepTextOptions {
  settings: QualitySettings;
  removeMetadata: boolean;
  codec: ImageCodec;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Lets the page paint between images. Tests pass a no-op. */
  yieldToUi?: () => Promise<void>;
}

export interface KeepTextOutcome {
  bytes: Uint8Array<ArrayBuffer> | null;
  cancelled: boolean;
  error: string | null;
  pageCount: number;
  imagesFound: number;
  imagesChanged: number;
  skipped: SkipCounts;
  metadataRemoved: boolean;
}

const EMPTY: KeepTextOutcome = {
  bytes: null,
  cancelled: false,
  error: null,
  pageCount: 0,
  imagesFound: 0,
  imagesChanged: 0,
  skipped: {},
  metadataRemoved: false,
};

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function compressKeepText(
  input: Uint8Array,
  name: string,
  options: KeepTextOptions,
): Promise<KeepTextOutcome> {
  const inputError = checkInputFile(name, input);
  if (inputError) return { ...EMPTY, error: inputError };
  if (options.signal?.aborted) return { ...EMPTY, cancelled: true };

  const lib = await import('pdf-lib');
  const {
    PDFDocument,
    PDFName,
    PDFNumber,
    PDFArray,
    PDFDict: DictClass,
    PDFRef: RefClass,
    PDFRawStream: StreamClass,
    PDFBool,
  } = lib;
  const yieldToUi = options.yieldToUi ?? defaultYield;

  let doc;
  try {
    doc = await PDFDocument.load(input, { updateMetadata: false });
  } catch (err) {
    return { ...EMPTY, error: describeLoadError(err, name) };
  }
  if (options.signal?.aborted) return { ...EMPTY, cancelled: true };

  const pageCount = doc.getPageCount();
  if (pageCount < 1) return { ...EMPTY, error: `${name} has no pages.` };

  const context = doc.context;
  const N = (s: string) => PDFName.of(s);

  let longestSide = 0;
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    longestSide = Math.max(longestSide, width, height);
  }
  const maxSide = maxLongSidePx(options.settings.dpi, longestSide);

  // ── Find every image and every image used as another's mask ────────────────
  interface Candidate {
    ref: PDFRef;
    stream: PDFRawStream;
  }
  const images: Candidate[] = [];
  const maskTargets = new Set<string>();

  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    if (!(obj instanceof StreamClass)) continue;
    const subtype = obj.dict.lookup(N('Subtype'));
    if (!(subtype instanceof PDFName) || subtype.asString() !== '/Image') continue;
    images.push({ ref, stream: obj });
    for (const key of ['SMask', 'Mask']) {
      const raw = obj.dict.get(N(key));
      if (raw instanceof RefClass) maskTargets.add(raw.toString());
    }
  }

  const filterOf = (dict: PDFDict): { filter: ImageFilter; predictor: number } => {
    let f = dict.lookup(N('Filter'));
    if (f instanceof PDFArray) {
      if (f.size() !== 1) return { filter: 'other', predictor: 1 };
      f = f.lookup(0);
    }
    if (f === undefined) return { filter: 'none', predictor: 1 };
    if (!(f instanceof PDFName)) return { filter: 'other', predictor: 1 };
    const label = f.asString();
    if (label === '/DCTDecode' || label === '/DCT') return { filter: 'dct', predictor: 1 };
    if (label === '/FlateDecode' || label === '/Fl') {
      let parms = dict.lookup(N('DecodeParms'));
      if (parms instanceof PDFArray) parms = parms.lookup(0);
      let predictor = 1;
      if (parms instanceof DictClass) {
        const p = parms.lookup(N('Predictor'));
        if (p instanceof PDFNumber) predictor = p.asNumber();
      }
      return { filter: 'flate', predictor };
    }
    return { filter: 'other', predictor: 1 };
  };

  const colourOf = (dict: PDFDict): ImageColour => {
    const cs = dict.lookup(N('ColorSpace'));
    if (cs instanceof PDFName) {
      const s = cs.asString();
      if (s === '/DeviceRGB' || s === '/RGB') return 'rgb';
      if (s === '/DeviceGray' || s === '/G') return 'gray';
      if (s === '/DeviceCMYK' || s === '/CMYK') return 'cmyk';
      return 'other';
    }
    if (cs instanceof PDFArray) {
      const head = cs.lookup(0);
      if (!(head instanceof PDFName)) return 'other';
      const s = head.asString();
      if (s === '/CalRGB') return 'rgb';
      if (s === '/CalGray') return 'gray';
      if (s === '/Indexed' || s === '/I') return 'indexed';
      if (s === '/ICCBased') {
        const profile = cs.lookup(1);
        if (profile instanceof StreamClass) {
          const n = profile.dict.lookup(N('N'));
          if (n instanceof PDFNumber) {
            if (n.asNumber() === 3) return 'rgb';
            if (n.asNumber() === 1) return 'gray';
            if (n.asNumber() === 4) return 'cmyk';
          }
        }
      }
    }
    return 'other';
  };

  const numberOf = (dict: PDFDict, key: string): number | null => {
    const v = dict.lookup(N(key));
    return v instanceof PDFNumber ? v.asNumber() : null;
  };

  const skipped: SkipCounts = {};
  const skip = (reason: SkipReason) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
  };

  let imagesChanged = 0;
  let done = 0;
  options.onProgress?.(0, images.length);

  for (const { ref, stream } of images) {
    if (options.signal?.aborted) return { ...EMPTY, cancelled: true, pageCount };
    const dict = stream.dict;
    const { filter, predictor } = filterOf(dict);
    const colour = colourOf(dict);
    const stored = stream.contents;
    const width = numberOf(dict, 'Width') ?? 0;
    const height = numberOf(dict, 'Height') ?? 0;
    const maskFlag = dict.lookup(N('ImageMask'));

    const info: ImageInfo = {
      width,
      height,
      bitsPerComponent: numberOf(dict, 'BitsPerComponent'),
      colour,
      // The TIFF predictor (2) is not redone here, so treat it as an unsupported format.
      filter: filter === 'flate' && predictor === 2 ? 'other' : filter,
      isImageMask: maskFlag instanceof PDFBool && maskFlag.asBoolean(),
      hasDecode: dict.has(N('Decode')),
      hasHardMask: dict.has(N('Mask')) || dict.has(N('Matte')),
      isMaskOfOther: maskTargets.has(ref.toString()),
      byteLength: stored.byteLength,
      ...(filter === 'dct' ? { jpegComponents: readJpegInfo(stored)?.components ?? null } : {}),
    };

    const verdict = classifyImage(info);
    if (!verdict.eligible) {
      skip(verdict.reason);
    } else {
      const replaced = await tryReplace();
      if (replaced === 'changed') imagesChanged += 1;
      else if (replaced !== 'kept') skip(replaced);
    }

    done += 1;
    options.onProgress?.(done, images.length);
    await yieldToUi();

    async function tryReplace(): Promise<'changed' | 'kept' | SkipReason> {
      const channels: 1 | 3 = colour === 'gray' ? 1 : 3;
      let source: ImageSource;
      if (filter === 'dct') {
        source = { kind: 'jpeg', bytes: stored };
      } else {
        let samples: Uint8Array;
        try {
          samples = filter === 'none' ? stored : lib.decodePDFRawStream(stream).decode();
        } catch {
          return 'unreadable';
        }
        if (filter === 'flate' && predictor >= 10) {
          const undone = undoPngPredictor(samples, width, channels);
          if (!undone) return 'unreadable';
          samples = undone;
        } else if (filter === 'flate' && predictor !== 1) {
          return 'filter';
        }
        if (samples.byteLength < width * height * channels) return 'unreadable';
        source = { kind: 'raw', width, height, channels, data: samples };
      }

      const target = targetImageSize(width, height, maxSide);
      let jpeg: Uint8Array | null;
      try {
        jpeg = await options.codec.reencode(source, target, options.settings.quality / 100);
      } catch {
        return 'unreadable';
      }
      if (!jpeg) return 'unreadable';
      if (!keepIfSmaller(stored.byteLength, jpeg.byteLength)) return 'kept';

      const next = context.obj({}) as PDFDict;
      for (const [key, value] of dict.entries()) {
        const k = key.asString();
        if (
          k === '/Filter' ||
          k === '/DecodeParms' ||
          k === '/Length' ||
          k === '/Width' ||
          k === '/Height' ||
          k === '/BitsPerComponent' ||
          k === '/ColorSpace' ||
          k === '/DL' ||
          k === '/F' ||
          k === '/FFilter' ||
          k === '/FDecodeParms'
        ) {
          continue;
        }
        next.set(key, value);
      }
      next.set(N('Width'), context.obj(target.width));
      next.set(N('Height'), context.obj(target.height));
      next.set(N('BitsPerComponent'), context.obj(8));
      next.set(N('Filter'), N('DCTDecode'));
      // The codec writes a 3-component JPEG, so a gray image is stored as (gray-looking) RGB.
      const original = dict.get(N('ColorSpace'));
      next.set(N('ColorSpace'), colour === 'gray' || !original ? N('DeviceRGB') : original);
      context.assign(ref, StreamClass.of(next, jpeg));
      return 'changed';
    }
  }

  // ── Optional: drop the document information and XMP metadata ────────────────
  let metadataRemoved = false;
  if (options.removeMetadata) {
    const info = context.trailerInfo.Info;
    if (info) {
      if (info instanceof RefClass) context.delete(info);
      delete context.trailerInfo.Info;
      metadataRemoved = true;
    }
    const xmp = doc.catalog.get(N('Metadata'));
    if (xmp) {
      doc.catalog.delete(N('Metadata'));
      if (xmp instanceof RefClass) context.delete(xmp);
      metadataRemoved = true;
    }
  }

  if (options.signal?.aborted) return { ...EMPTY, cancelled: true, pageCount };
  await yieldToUi();

  let saved: Uint8Array;
  try {
    saved = await doc.save({ useObjectStreams: true });
  } catch {
    return { ...EMPTY, pageCount, error: `${name} could not be saved after compressing.` };
  }
  if (options.signal?.aborted) return { ...EMPTY, cancelled: true, pageCount };

  // Prove the result opens and still has every page before offering it.
  try {
    const check = await PDFDocument.load(saved, { updateMetadata: false });
    if (check.getPageCount() !== pageCount) throw new Error('page count changed');
  } catch {
    return {
      ...EMPTY,
      pageCount,
      error: `${name} could not be rebuilt safely, so the original was left alone.`,
    };
  }

  return {
    bytes: new Uint8Array(saved),
    cancelled: false,
    error: null,
    pageCount,
    imagesFound: images.length,
    imagesChanged,
    skipped,
    metadataRemoved,
  };
}
