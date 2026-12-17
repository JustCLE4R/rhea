import { describe, expect, it } from 'vitest';
import {
  ACCEPTED_TYPES,
  DEFAULT_PREPROCESS,
  INVERT_OPTIONS,
  LOW_CONFIDENCE_THRESHOLD,
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
  MAX_IMAGE_BYTES,
  MAX_INDENT_COLUMNS,
  MAX_PAGES_PER_RUN,
  MAX_PDF_BYTES,
  MAX_SOURCE_PIXELS,
  MIN_CONTRAST_SPAN,
  MIN_TEXT_LAYER_CHARS,
  OCR_LANGUAGE_OPTIONS,
  OCR_MODE_OPTIONS,
  UPSCALE_OPTIONS,
  applyPreprocessing,
  autoUpscaleFactor,
  buildOutput,
  classifyFile,
  contrastRange,
  countWordsAndLines,
  describeProgress,
  engineProfile,
  extractLines,
  fileProblem,
  hasPdfMagic,
  hasUsableTextLayer,
  imageHeaderProblem,
  languageCodes,
  makeOcrPageResult,
  makeTextLayerPageResult,
  meanConfidence,
  medianCharWidth,
  normalizeCode,
  normalizeText,
  outputFileName,
  overallProgress,
  parsePageRange,
  planCanvas,
  rebuildIndentation,
  shouldInvert,
  sniffImage,
  statusToStage,
  summarizeLuminance,
  summarize,
  type LuminanceSummary,
  type OcrLine,
  type OcrProgress,
  type OcrWord,
  type PageResult,
} from './logic';

// --- fixtures ---------------------------------------------------------------------------------

/** One monospaced line: `cw` pixels per character, starting at `left`, sitting on `baseline`. */
function mono(text: string, left: number, baseline: number, cw = 10): OcrLine {
  const words: OcrWord[] = [];
  let column = 0;
  for (const part of text.split(' ')) {
    if (part !== '') {
      words.push({
        text: part,
        confidence: 90,
        bbox: { x0: left + column * cw, y0: baseline - 20, x1: left + (column + part.length) * cw, y1: baseline },
      });
    }
    column += part.length + 1;
  }
  return {
    text,
    // The box reaches below the baseline (descenders), so the tests prove the baseline is preferred.
    bbox: { x0: left, y0: baseline - 20, x1: left + text.length * cw, y1: baseline + 4 },
    baselineY: baseline,
    words,
  };
}

const be32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number): number[] => [n & 255, (n >>> 8) & 255];
const le24 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const le32 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const text = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));
const pad = (bytes: number[], length: number): Uint8Array => {
  const out = new Uint8Array(Math.max(length, bytes.length));
  out.set(bytes);
  return out;
};

const png = (w: number, h: number): Uint8Array =>
  pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...text('IHDR'), ...be32(w), ...be32(h)], 40);
const gif = (w: number, h: number): Uint8Array => pad([...text('GIF89a'), ...le16(w), ...le16(h)], 20);
const bmp = (w: number, h: number): Uint8Array =>
  pad([...text('BM'), 0, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, ...le32(40), ...le32(w), ...le32(h)], 60);
const bmpOs2 = (w: number, h: number): Uint8Array =>
  pad([...text('BM'), 0, 0, 0, 0, 0, 0, 0, 0, 26, 0, 0, 0, ...le32(12), ...le16(w), ...le16(h)], 40);
const webpLossy = (w: number, h: number): Uint8Array =>
  pad([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8 '), 0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h)], 40);
const webpLossless = (w: number, h: number): Uint8Array =>
  pad([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8L'), 0, 0, 0, 0, 0x2f, ...le32(((h - 1) << 14) | (w - 1))], 40);
const webpExtended = (w: number, h: number): Uint8Array =>
  pad([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8X'), 0, 0, 0, 0, 0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)], 40);
const jpeg = (w: number, h: number, withSof = true): Uint8Array =>
  pad(
    [
      0xff, 0xd8,
      0xff, 0xe0, 0x00, 0x10, ...text('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
      ...(withSof ? [0xff, 0xc0, 0x00, 0x11, 8, (h >> 8) & 255, h & 255, (w >> 8) & 255, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1] : []),
    ],
    60,
  );

const NO_SUMMARY: LuminanceSummary = { samples: 0, mean: 0, darkFraction: 0, low: 0, high: 255 };
const summary = (partial: Partial<LuminanceSummary>): LuminanceSummary => ({ ...NO_SUMMARY, samples: 100, ...partial });

// --- options ----------------------------------------------------------------------------------

describe('options', () => {
  it('lists unique values and contains the defaults', () => {
    for (const options of [OCR_LANGUAGE_OPTIONS, OCR_MODE_OPTIONS, INVERT_OPTIONS, UPSCALE_OPTIONS]) {
      const values = options.map((option) => option.value);
      expect(new Set(values).size).toBe(values.length);
    }
    expect(OCR_LANGUAGE_OPTIONS.map((o) => o.value)).toEqual(['eng', 'ind', 'eng+ind']);
    expect(OCR_MODE_OPTIONS.map((o) => o.value)).toEqual(['text', 'code']);
    expect(INVERT_OPTIONS.map((o) => o.value)).toContain(DEFAULT_PREPROCESS.invert);
    expect(UPSCALE_OPTIONS.map((o) => o.value)).toContain(DEFAULT_PREPROCESS.upscale);
  });

  it('defaults to automatic preprocessing', () => {
    expect(DEFAULT_PREPROCESS).toEqual({ grayscale: true, contrast: true, invert: 'auto', upscale: 'auto' });
  });

  it('accepts the documented image types and PDF', () => {
    expect(ACCEPTED_TYPES.split(',')).toEqual(['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/gif', 'application/pdf']);
  });
});

describe('languageCodes', () => {
  it('maps each option to Tesseract codes', () => {
    expect(languageCodes('eng')).toEqual(['eng']);
    expect(languageCodes('ind')).toEqual(['ind']);
    expect(languageCodes('eng+ind')).toEqual(['eng', 'ind']);
    expect(languageCodes('ind+eng')).toEqual(['ind', 'eng']);
  });

  it('falls back to English for empty, unknown and repeated input', () => {
    expect(languageCodes('')).toEqual(['eng']);
    expect(languageCodes('fra')).toEqual(['eng']);
    expect(languageCodes('eng+fra')).toEqual(['eng']);
    expect(languageCodes('eng+eng')).toEqual(['eng']);
    expect(languageCodes(undefined as unknown as string)).toEqual(['eng']);
  });
});

// --- input checks -----------------------------------------------------------------------------

describe('classifyFile', () => {
  it('trusts a MIME type over the extension', () => {
    expect(classifyFile({ name: 'a.png', type: 'image/png' })).toBe('image');
    expect(classifyFile({ name: 'a.bin', type: 'image/jpeg' })).toBe('image');
    expect(classifyFile({ name: 'a.bin', type: 'image/x-ms-bmp' })).toBe('image');
    expect(classifyFile({ name: 'a.bin', type: 'application/pdf' })).toBe('pdf');
    expect(classifyFile({ name: 'a.png', type: 'text/plain' })).toBeNull();
    expect(classifyFile({ name: 'a.png', type: 'image/svg+xml' })).toBeNull();
    expect(classifyFile({ name: 'a.heic', type: 'image/heic' })).toBeNull();
  });

  it('falls back to the extension when there is no MIME type', () => {
    expect(classifyFile({ name: 'PHOTO.JPG', type: '' })).toBe('image');
    expect(classifyFile({ name: 'scan.PDF', type: '' })).toBe('pdf');
    for (const extension of ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif']) {
      expect(classifyFile({ name: `x.${extension}`, type: '' })).toBe('image');
    }
    expect(classifyFile({ name: 'notes.txt', type: '' })).toBeNull();
    expect(classifyFile({ name: 'archive', type: '' })).toBeNull();
  });

  it('rejects empty and missing metadata', () => {
    expect(classifyFile({})).toBeNull();
    expect(classifyFile({ name: '', type: '' })).toBeNull();
  });
});

describe('fileProblem', () => {
  it('accepts a normal image and a normal PDF', () => {
    expect(fileProblem({ name: 'a.png', type: 'image/png', size: 1000 })).toBeNull();
    expect(fileProblem({ name: 'a.pdf', type: 'application/pdf', size: 1000 })).toBeNull();
  });

  it('names the file and the allowed types when the type is wrong', () => {
    const message = fileProblem({ name: 'notes.txt', type: 'text/plain', size: 10 });
    expect(message).toContain('notes.txt');
    expect(message).toContain('PDF');
  });

  it('rejects empty files, including a missing or NaN size', () => {
    expect(fileProblem({ name: 'a.png', type: 'image/png', size: 0 })).toContain('empty');
    expect(fileProblem({ name: 'a.png', type: 'image/png' })).toContain('empty');
    expect(fileProblem({ name: 'a.png', type: 'image/png', size: Number.NaN })).toContain('empty');
  });

  it('enforces the image size limit at its boundary', () => {
    expect(fileProblem({ name: 'a.png', type: 'image/png', size: MAX_IMAGE_BYTES })).toBeNull();
    const message = fileProblem({ name: 'a.png', type: 'image/png', size: MAX_IMAGE_BYTES + 1 });
    expect(message).toContain('images');
    expect(message).toContain('25 MB');
  });

  it('enforces the PDF size limit at its boundary', () => {
    expect(fileProblem({ name: 'a.pdf', type: 'application/pdf', size: MAX_PDF_BYTES })).toBeNull();
    const message = fileProblem({ name: 'a.pdf', type: 'application/pdf', size: MAX_PDF_BYTES + 1 });
    expect(message).toContain('PDFs');
    expect(message).toContain('50 MB');
  });

  it('copes with a missing name', () => {
    expect(fileProblem({ type: 'text/plain', size: 5 })).toContain('This file');
  });
});

describe('hasPdfMagic', () => {
  it('finds the header, including after a little junk', () => {
    expect(hasPdfMagic(text('%PDF-1.7\n'))).toBe(true);
    expect(hasPdfMagic([0xef, 0xbb, 0xbf, ...text('%PDF-1.4')])).toBe(true);
  });

  it('rejects other content, empty input and a header past the first kilobyte', () => {
    expect(hasPdfMagic(text('<html>'))).toBe(false);
    expect(hasPdfMagic([])).toBe(false);
    expect(hasPdfMagic(text('%PDF'))).toBe(false);
    expect(hasPdfMagic(pad(text('%PDF-1.4'), 1100).map((b, i) => (i < 1000 ? 0 : b)))).toBe(false);
    const late = new Uint8Array(1200);
    late.set(text('%PDF-'), 1100);
    expect(hasPdfMagic(late)).toBe(false);
  });
});

describe('sniffImage', () => {
  it('reads PNG, GIF and BMP sizes', () => {
    expect(sniffImage(png(640, 480))).toEqual({ format: 'png', width: 640, height: 480 });
    expect(sniffImage(gif(320, 200))).toEqual({ format: 'gif', width: 320, height: 200 });
    expect(sniffImage(bmp(100, 50))).toEqual({ format: 'bmp', width: 100, height: 50 });
  });

  it('reads a top-down BMP (negative height) and an OS/2 BMP', () => {
    expect(sniffImage(bmp(100, -50))).toEqual({ format: 'bmp', width: 100, height: 50 });
    expect(sniffImage(bmpOs2(64, 32))).toEqual({ format: 'bmp', width: 64, height: 32 });
  });

  it('reads all three WebP flavours', () => {
    expect(sniffImage(webpLossy(800, 600))).toEqual({ format: 'webp', width: 800, height: 600 });
    expect(sniffImage(webpLossless(801, 601))).toEqual({ format: 'webp', width: 801, height: 601 });
    expect(sniffImage(webpExtended(1920, 1080))).toEqual({ format: 'webp', width: 1920, height: 1080 });
  });

  it('reads a JPEG past its APP0 segment', () => {
    expect(sniffImage(jpeg(1024, 768))).toEqual({ format: 'jpeg', width: 1024, height: 768 });
  });

  it('returns null for a JPEG with no frame header, other formats, junk and short input', () => {
    expect(sniffImage(jpeg(10, 10, false))).toBeNull();
    expect(sniffImage(text('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImage(pad(text('hello world, this is text'), 40))).toBeNull();
    expect(sniffImage(new Uint8Array(0))).toBeNull();
    expect(sniffImage(png(1, 1).slice(0, 10))).toBeNull();
    expect(sniffImage(null as unknown as Uint8Array)).toBeNull();
  });

  it('returns null for a zero-sized image', () => {
    expect(sniffImage(png(0, 10))).toBeNull();
    expect(sniffImage(png(10, 0))).toBeNull();
    expect(sniffImage(gif(0, 0))).toBeNull();
  });
});

describe('imageHeaderProblem', () => {
  it('explains an unreadable image', () => {
    expect(imageHeaderProblem(null, 'a.png')).toContain('a.png');
    expect(imageHeaderProblem(null)).toContain('This file');
  });

  it('allows an image at the pixel cap and refuses one just over it', () => {
    expect(imageHeaderProblem({ format: 'png', width: 7000, height: 7142 })).toBeNull();
    expect(7000 * 7142).toBeLessThanOrEqual(MAX_SOURCE_PIXELS);
    expect(imageHeaderProblem({ format: 'png', width: 5000, height: 10_000 })).toBeNull();
    const message = imageHeaderProblem({ format: 'png', width: 5000, height: 10_001 }, 'big.png');
    expect(message).toContain('big.png');
    expect(message).toContain('MP');
  });
});

// --- canvas planning --------------------------------------------------------------------------

describe('autoUpscaleFactor', () => {
  it('enlarges small images toward 2000 px in half steps, up to 3×', () => {
    expect(autoUpscaleFactor(1000)).toBe(2);
    expect(autoUpscaleFactor(800)).toBe(2.5);
    expect(autoUpscaleFactor(1300)).toBe(1.5);
    expect(autoUpscaleFactor(500)).toBe(3);
    expect(autoUpscaleFactor(100)).toBe(3);
  });

  it('leaves images over 1600 px alone, and treats bad input as 1', () => {
    expect(autoUpscaleFactor(1600)).toBe(1.5);
    expect(autoUpscaleFactor(1601)).toBe(1);
    expect(autoUpscaleFactor(4000)).toBe(1);
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(autoUpscaleFactor(bad)).toBe(1);
  });
});

describe('planCanvas', () => {
  it('returns null for a source without a usable size', () => {
    for (const [w, h] of [[0, 10], [10, 0], [-1, 10], [Number.NaN, 10], [10, Number.POSITIVE_INFINITY]] as const) {
      expect(planCanvas(w, h)).toBeNull();
    }
  });

  it('applies each upscale setting', () => {
    expect(planCanvas(800, 600, 'off')).toMatchObject({ width: 800, height: 600, factor: 1 });
    expect(planCanvas(800, 600, '2')).toMatchObject({ width: 1600, height: 1200, factor: 2 });
    expect(planCanvas(800, 600, '3')).toMatchObject({ width: 2400, height: 1800, factor: 3 });
    expect(planCanvas(800, 600, 'auto')).toMatchObject({ width: 2000, height: 1500, factor: 2.5 });
    expect(planCanvas(1920, 1080, 'auto')).toMatchObject({ width: 1920, height: 1080, factor: 1 });
    expect(planCanvas(1, 1)).toMatchObject({ width: 3, height: 3 });
  });

  it('keeps a canvas exactly at the side cap, and shrinks one just over it', () => {
    expect(planCanvas(MAX_CANVAS_SIDE, 100, 'off')).toMatchObject({ width: MAX_CANVAS_SIDE, height: 100, factor: 1 });
    expect(planCanvas(MAX_CANVAS_SIDE * 2, 100, 'off')).toMatchObject({ width: MAX_CANVAS_SIDE, height: 50, factor: 0.5 });
    const over = planCanvas(MAX_CANVAS_SIDE + 1, 100, 'off');
    expect(over?.width).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(over?.width).toBeGreaterThanOrEqual(MAX_CANVAS_SIDE - 1);
  });

  it('keeps a canvas exactly at the pixel cap, and shrinks one just over it', () => {
    expect(planCanvas(4000, 4000, 'off')).toMatchObject({ width: 4000, height: 4000, factor: 1 });
    const over = planCanvas(4001, 4001, 'off');
    expect((over?.width ?? 0) * (over?.height ?? 0)).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(over?.factor).toBeLessThan(1);
  });

  it('never lets an explicit upscale break either cap', () => {
    const plan = planCanvas(3000, 3000, '3');
    expect(plan?.width).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect((plan?.width ?? 0) * (plan?.height ?? 0)).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(plan?.factor).toBeGreaterThan(1);
  });

  it('never produces a zero-sized canvas', () => {
    const plan = planCanvas(100_000, 1, 'off');
    expect(plan?.width).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(plan?.height).toBe(1);
  });
});

// --- pixels -----------------------------------------------------------------------------------

describe('summarizeLuminance', () => {
  it('reports no samples for empty or missing input', () => {
    expect(summarizeLuminance([]).samples).toBe(0);
    expect(summarizeLuminance([1, 2, 3]).samples).toBe(0);
    expect(summarizeLuminance(null as unknown as number[]).samples).toBe(0);
  });

  it('describes all-white, all-black and half-and-half images', () => {
    const white = summarizeLuminance(new Array<number>(16).fill(255));
    expect(white).toMatchObject({ samples: 4, mean: 255, darkFraction: 0, low: 255, high: 255 });
    const black = summarizeLuminance(new Array<number>(16).fill(0));
    expect(black).toMatchObject({ samples: 4, mean: 0, darkFraction: 1, low: 0, high: 0 });
    const half = summarizeLuminance([0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
    expect(half).toMatchObject({ samples: 4, mean: 127.5, darkFraction: 0.5, low: 0, high: 255 });
  });

  it('samples at most maxSamples pixels, and at least one', () => {
    const pixels = [0, 0, 0, 255, 9, 9, 9, 255, 9, 9, 9, 255, 9, 9, 9, 255, 255, 255, 255, 255, 9, 9, 9, 255, 9, 9, 9, 255, 9, 9, 9, 255];
    expect(summarizeLuminance(pixels, 2)).toMatchObject({ samples: 2, mean: 127.5 });
    expect(summarizeLuminance(pixels, 0).samples).toBe(1);
  });

  it('treats NaN channel values as 0', () => {
    expect(summarizeLuminance([Number.NaN, Number.NaN, Number.NaN, 255]).mean).toBe(0);
  });
});

describe('shouldInvert', () => {
  it('obeys on and off regardless of the image', () => {
    expect(shouldInvert(summary({ mean: 250 }), 'on')).toBe(true);
    expect(shouldInvert(summary({ mean: 10, darkFraction: 1 }), 'off')).toBe(false);
  });

  it('auto-inverts dark screenshots but not light ones', () => {
    expect(shouldInvert(summary({ mean: 30, darkFraction: 0.9 }), 'auto')).toBe(true);
    expect(shouldInvert(summary({ mean: 235, darkFraction: 0.05 }), 'auto')).toBe(false);
    expect(shouldInvert(summary({ mean: 120, darkFraction: 0.5 }), 'auto')).toBe(false);
  });

  it('has exact thresholds: mean below 115 and at least 60% dark', () => {
    expect(shouldInvert(summary({ mean: 114.9, darkFraction: 0.6 }), 'auto')).toBe(true);
    expect(shouldInvert(summary({ mean: 115, darkFraction: 0.6 }), 'auto')).toBe(false);
    expect(shouldInvert(summary({ mean: 100, darkFraction: 0.59 }), 'auto')).toBe(false);
  });

  it('never auto-inverts when there are no samples', () => {
    expect(shouldInvert(NO_SUMMARY, 'auto')).toBe(false);
  });
});

describe('contrastRange', () => {
  it('returns null without samples, with a flat image, or when the range is already full', () => {
    expect(contrastRange(NO_SUMMARY, false)).toBeNull();
    expect(contrastRange(summary({ low: 100, high: 100 + MIN_CONTRAST_SPAN - 1 }), false)).toBeNull();
    expect(contrastRange(summary({ low: 0, high: 255 }), false)).toBeNull();
  });

  it('returns the measured range, mapped through inversion when the image is inverted', () => {
    expect(contrastRange(summary({ low: 100, high: 100 + MIN_CONTRAST_SPAN }), false)).toEqual({ low: 100, high: 100 + MIN_CONTRAST_SPAN });
    expect(contrastRange(summary({ low: 30, high: 200 }), false)).toEqual({ low: 30, high: 200 });
    expect(contrastRange(summary({ low: 30, high: 200 }), true)).toEqual({ low: 55, high: 225 });
    expect(contrastRange(summary({ low: 100, high: 110 }), true)).toBeNull();
  });
});

describe('applyPreprocessing', () => {
  const off = { grayscale: false, invert: false, contrast: null };

  it('does nothing with every operation off', () => {
    const pixels = new Uint8ClampedArray([10, 20, 30, 255]);
    applyPreprocessing(pixels, off);
    expect(Array.from(pixels)).toEqual([10, 20, 30, 255]);
  });

  it('converts to grayscale with the usual weights and keeps alpha', () => {
    const pixels = new Uint8ClampedArray([255, 0, 0, 200, 0, 255, 0, 100, 0, 0, 255, 50]);
    applyPreprocessing(pixels, { ...off, grayscale: true });
    expect(Array.from(pixels)).toEqual([76, 76, 76, 200, 150, 150, 150, 100, 29, 29, 29, 50]);
  });

  it('inverts each channel', () => {
    const pixels = new Uint8ClampedArray([10, 20, 30, 255]);
    applyPreprocessing(pixels, { ...off, invert: true });
    expect(Array.from(pixels)).toEqual([245, 235, 225, 255]);
  });

  it('stretches the contrast range to 0–255 and clamps outside it', () => {
    const pixels = new Uint8ClampedArray([50, 50, 50, 255, 100, 100, 100, 255, 150, 150, 150, 255, 20, 20, 20, 255, 200, 200, 200, 255]);
    applyPreprocessing(pixels, { ...off, contrast: { low: 50, high: 150 } });
    expect(Array.from(pixels)).toEqual([0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
  });

  it('inverts before it stretches', () => {
    const pixels = new Uint8ClampedArray([205, 205, 205, 255]);
    applyPreprocessing(pixels, { grayscale: true, invert: true, contrast: { low: 50, high: 150 } });
    expect(Array.from(pixels)).toEqual([0, 0, 0, 255]);
  });

  it('survives a zero-width range, empty input, a partial trailing pixel and plain arrays', () => {
    const flat = new Uint8ClampedArray([100, 100, 100, 255]);
    expect(() => applyPreprocessing(flat, { ...off, contrast: { low: 100, high: 100 } })).not.toThrow();
    expect(() => applyPreprocessing(new Uint8ClampedArray(0), { grayscale: true, invert: true, contrast: null })).not.toThrow();
    const partial = new Uint8ClampedArray([10, 20, 30, 255, 7, 8]);
    applyPreprocessing(partial, { ...off, invert: true });
    expect(Array.from(partial)).toEqual([245, 235, 225, 255, 7, 8]);
    const plain = [10, 20, 30, 255];
    applyPreprocessing(plain, { ...off, invert: true });
    expect(plain).toEqual([245, 235, 225, 255]);
  });
});

// --- engine profile ---------------------------------------------------------------------------

describe('engineProfile', () => {
  it('keeps defaults and dictionaries for text mode', () => {
    expect(engineProfile('eng', 'text')).toEqual({
      languages: 'eng',
      initConfig: {},
      parameters: { tessedit_pageseg_mode: '3', preserve_interword_spaces: '0' },
    });
  });

  it('keeps spacing, uses one block and disables every dictionary in code mode', () => {
    const profile = engineProfile('eng', 'code');
    expect(profile.parameters).toEqual({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    expect(profile.initConfig).toEqual({
      load_system_dawg: '0',
      load_freq_dawg: '0',
      load_punc_dawg: '0',
      load_number_dawg: '0',
      load_unambig_dawg: '0',
      load_bigram_dawg: '0',
    });
  });

  it('passes the language selection through, falling back to English', () => {
    expect(engineProfile('eng+ind', 'text').languages).toBe('eng+ind');
    expect(engineProfile('ind', 'code').languages).toBe('ind');
    expect(engineProfile('xx' as 'eng', 'text').languages).toBe('eng');
  });
});

// --- recognised lines -------------------------------------------------------------------------

describe('extractLines', () => {
  const block = (lines: unknown[]) => [{ paragraphs: [{ lines }] }];

  it('returns nothing for empty or malformed results', () => {
    for (const bad of [null, undefined, 5, 'x', {}, [], [null], [{}], [{ paragraphs: 3 }], [{ paragraphs: [null] }], [{ paragraphs: [{}] }]]) {
      expect(extractLines(bad)).toEqual([]);
    }
  });

  it('flattens blocks, paragraphs and lines in order', () => {
    const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
    const result = extractLines([
      { paragraphs: [{ lines: [{ text: 'a', bbox: box, words: [] }] }, { lines: [{ text: 'b', bbox: box, words: [] }] }] },
      { paragraphs: [{ lines: [{ text: 'c', bbox: box, words: [] }] }] },
    ]);
    expect(result.map((line) => line.text)).toEqual(['a', 'b', 'c']);
  });

  it('skips lines with a non-string text or a bad box, and words with a bad box', () => {
    const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
    const result = extractLines(
      block([
        { text: 5, bbox: box },
        { text: 'no box' },
        { text: 'bad box', bbox: { x0: Number.NaN, y0: 0, x1: 1, y1: 1 } },
        {
          text: 'ok',
          bbox: box,
          words: [{ text: 'ok', confidence: 88, bbox: box }, { text: 'lost', confidence: 70 }, { text: 7, bbox: box }, null],
        },
      ]),
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.words).toEqual([{ text: 'ok', confidence: 88, bbox: box }]);
  });

  it('keeps a word whose confidence is not a number, as NaN, and tolerates a missing words array', () => {
    const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
    const [withWords] = extractLines(block([{ text: 'a', bbox: box, words: [{ text: 'a', confidence: 'high', bbox: box }] }]));
    expect(Number.isNaN(withWords?.words[0]?.confidence)).toBe(true);
    const [withoutWords] = extractLines(block([{ text: 'a', bbox: box }]));
    expect(withoutWords?.words).toEqual([]);
  });

  it('reads the baseline height when present and omits it otherwise', () => {
    const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
    const [withBaseline, without] = extractLines(
      block([
        { text: 'a', bbox: box, baseline: { x0: 0, y0: 40, x1: 10, y1: 42 } },
        { text: 'b', bbox: box },
      ]),
    );
    expect(withBaseline?.baselineY).toBe(41);
    expect(without && 'baselineY' in without).toBe(false);
  });
});

describe('medianCharWidth', () => {
  it('is 0 without any lines or boxes', () => {
    expect(medianCharWidth([])).toBe(0);
    expect(medianCharWidth([{ text: '', bbox: { x0: 0, y0: 0, x1: 0, y1: 0 }, words: [] }])).toBe(0);
  });

  it('measures monospaced text', () => {
    expect(medianCharWidth([mono('def main():', 0, 20), mono('    return 0', 0, 40)])).toBe(10);
    expect(medianCharWidth([mono('x', 0, 20, 12)])).toBe(12);
  });

  it('prefers words of two or more characters over single characters', () => {
    const odd: OcrLine = {
      text: 'i hello world',
      bbox: { x0: 0, y0: 0, x1: 130, y1: 20 },
      words: [
        { text: 'i', confidence: 90, bbox: { x0: 0, y0: 0, x1: 40, y1: 20 } },
        { text: 'hello', confidence: 90, bbox: { x0: 50, y0: 0, x1: 100, y1: 20 } },
        { text: 'world', confidence: 90, bbox: { x0: 110, y0: 0, x1: 160, y1: 20 } },
      ],
    };
    expect(medianCharWidth([odd])).toBe(10);
  });

  it('ignores zero-width words and falls back to whole-line boxes', () => {
    const zero: OcrLine = {
      text: 'abcd',
      bbox: { x0: 0, y0: 0, x1: 80, y1: 10 },
      words: [{ text: 'abcd', confidence: 90, bbox: { x0: 5, y0: 0, x1: 5, y1: 10 } }],
    };
    expect(medianCharWidth([zero])).toBe(20);
  });
});

describe('rebuildIndentation', () => {
  it('returns nothing for no lines, or lines with only whitespace', () => {
    expect(rebuildIndentation([])).toEqual([]);
    expect(rebuildIndentation([mono('   ', 0, 20)])).toEqual([]);
  });

  it('adds no indentation to lines that start at the same place', () => {
    expect(rebuildIndentation([mono('one', 50, 20), mono('two', 50, 40)])).toEqual(['one', 'two']);
  });

  it('turns the distance from the left edge into spaces, in character widths', () => {
    const lines = [mono('def f():', 100, 20), mono('return 1', 140, 40), mono('if x:', 140, 60), mono('pass', 180, 80), mono('end', 100, 100)];
    expect(rebuildIndentation(lines)).toEqual(['def f():', '    return 1', '    if x:', '        pass', 'end']);
  });

  it('measures from the leftmost line, not from the first one', () => {
    expect(rebuildIndentation([mono('inner', 140, 20), mono('outer', 100, 40), mono('inner', 140, 60)])).toEqual([
      '    inner',
      'outer',
      '    inner',
    ]);
  });

  it('writes tab-indented code as spaces', () => {
    // A tab is drawn four columns wide, so two nested tabs are eight columns from the margin.
    const lines = [mono('{', 20, 20), mono('\tx = 1;', 60, 40), mono('\t\ty = 2;', 100, 60)];
    const out = rebuildIndentation(lines);
    expect(out).toEqual(['{', '    x = 1;', '        y = 2;']);
    expect(out.join('')).not.toContain('\t');
  });

  it('does not invent indentation from a ragged left edge', () => {
    const lines = [mono('alpha', 97, 20), mono('beta', 100, 40), mono('gamma', 103, 60), mono('delta', 100, 80), mono('eps', 141, 100)];
    expect(rebuildIndentation(lines)).toEqual(['alpha', 'beta', 'gamma', 'delta', '    eps']);
  });

  it('still reads one column of indentation as one space', () => {
    expect(rebuildIndentation([mono('a', 100, 20), mono('b', 110, 40)])).toEqual(['a', ' b']);
  });

  it('caps indentation at the maximum number of columns', () => {
    const [, deep] = rebuildIndentation([mono('a', 0, 20), mono('b', 5000, 40)]);
    expect(deep).toBe(`${' '.repeat(MAX_INDENT_COLUMNS)}b`);
  });

  it('keeps the text and adds nothing when character width is unknown', () => {
    const blind: OcrLine = { text: '  hello ', bbox: { x0: 90, y0: 0, x1: 90, y1: 0 }, words: [] };
    expect(rebuildIndentation([blind, { ...blind, bbox: { x0: 10, y0: 0, x1: 10, y1: 0 } }])).toEqual(['hello', 'hello']);
  });

  it('falls back to the line box when a line has no words', () => {
    const wordless = (left: number, baseline: number): OcrLine => ({
      text: 'abcd',
      bbox: { x0: left, y0: baseline - 20, x1: left + 40, y1: baseline },
      baselineY: baseline,
      words: [],
    });
    expect(rebuildIndentation([wordless(0, 20), wordless(20, 40)])).toEqual(['abcd', '  abcd']);
  });

  it('restores blank lines from vertical gaps only when asked, never more than four', () => {
    const lines = [mono('a', 0, 100), mono('b', 0, 130), mono('c', 0, 160), mono('d', 0, 220)];
    expect(rebuildIndentation(lines)).toEqual(['a', 'b', 'c', 'd']);
    expect(rebuildIndentation(lines, { blankLines: true })).toEqual(['a', 'b', 'c', '', 'd']);
    const far = [mono('a', 0, 100), mono('b', 0, 130), mono('c', 0, 160), mono('d', 0, 1160)];
    expect(rebuildIndentation(far, { blankLines: true })).toEqual(['a', 'b', 'c', '', '', '', '', 'd']);
  });

  it('uses the baseline, not the box bottom, for line spacing', () => {
    // Boxes reach 4 px below the baseline, so box bottoms would be 4 px off; baselines are even.
    const lines = [mono('a', 0, 100), mono('b', 0, 130), mono('c', 0, 160)];
    expect(rebuildIndentation(lines, { blankLines: true })).toEqual(['a', 'b', 'c']);
  });
});

// --- normalisation ----------------------------------------------------------------------------

describe('normalizeCode', () => {
  it('straightens curly quotes', () => {
    expect(normalizeCode('‘a’ “b” „c‟ ′ ″')).toBe('\'a\' "b" "c" \' "');
  });

  it('expands every ligature', () => {
    expect(normalizeCode('ﬀ ﬁ ﬂ ﬃ ﬄ ﬅ ﬆ')).toBe('ff fi fl ffi ffl st st');
    expect(normalizeCode('con\uFB01g')).toBe('config');
  });

  it('turns non-breaking and odd spaces into plain spaces', () => {
    expect(normalizeCode('a\u00A0b\u2003c\u202Fd\u3000e\u2009f')).toBe('a b c d e f');
  });

  it('removes invisible characters that break compilers', () => {
    expect(normalizeCode('a\u200Bb\uFEFFc\u00ADd\u2060e')).toBe('abcde');
  });

  it('uses \\n line endings and trims trailing blanks, keeping leading indentation and inner spacing', () => {
    expect(normalizeCode('a  \r\n    b \t\rc\n\n\n')).toBe('a\n    b\nc');
    expect(normalizeCode('x   =   1\ty')).toBe('x   =   1\ty');
  });

  it('never guesses between look-alike characters', () => {
    const lookAlikes = 'O0 l1I| rn m vv w S5 B8';
    expect(normalizeCode(lookAlikes)).toBe(lookAlikes);
  });

  it('returns an empty string for empty or non-string input', () => {
    expect(normalizeCode('')).toBe('');
    expect(normalizeCode(undefined as unknown as string)).toBe('');
    expect(normalizeCode(42 as unknown as string)).toBe('');
  });
});

describe('normalizeText', () => {
  it('keeps typography but tidies line endings and trailing blanks', () => {
    expect(normalizeText('“Hello”  \r\nworld  \n\n\n\nend\n')).toBe('“Hello”\nworld\n\nend');
    expect(normalizeText('ﬁne')).toBe('ﬁne');
  });

  it('returns an empty string for empty or non-string input', () => {
    expect(normalizeText('')).toBe('');
    expect(normalizeText(null as unknown as string)).toBe('');
  });
});

// --- page range -------------------------------------------------------------------------------

describe('parsePageRange', () => {
  it('parses single pages and ranges, with or without spaces', () => {
    expect(parsePageRange('1-3,5', 10)).toEqual({ pages: [1, 2, 3, 5], error: null });
    expect(parsePageRange(' 1 - 3 , 5 ', 10)).toEqual({ pages: [1, 2, 3, 5], error: null });
    expect(parsePageRange('7', 10)).toEqual({ pages: [7], error: null });
  });

  it('sorts and de-duplicates', () => {
    expect(parsePageRange('5,1-3,2,5', 10).pages).toEqual([1, 2, 3, 5]);
  });

  it('treats an empty range as every page, when that fits the limit', () => {
    expect(parsePageRange('', 3)).toEqual({ pages: [1, 2, 3], error: null });
    expect(parsePageRange('   ', 3).pages).toEqual([1, 2, 3]);
    expect(parsePageRange(undefined as unknown as string, 2).pages).toEqual([1, 2]);
    expect(parsePageRange('', MAX_PAGES_PER_RUN).pages).toHaveLength(MAX_PAGES_PER_RUN);
  });

  it('asks for a range when an empty one would exceed the limit', () => {
    const result = parsePageRange('', MAX_PAGES_PER_RUN + 1);
    expect(result.pages).toEqual([]);
    expect(result.error).toContain(String(MAX_PAGES_PER_RUN + 1));
    expect(result.error).toContain(`1-${MAX_PAGES_PER_RUN}`);
  });

  it('allows exactly the limit and refuses one page more', () => {
    expect(parsePageRange(`1-${MAX_PAGES_PER_RUN}`, 80).pages).toHaveLength(MAX_PAGES_PER_RUN);
    const over = parsePageRange(`1-${MAX_PAGES_PER_RUN + 1}`, 80);
    expect(over.pages).toEqual([]);
    expect(over.error).toContain(String(MAX_PAGES_PER_RUN + 1));
    expect(parsePageRange('1-3,10-12', 80, 5).error).toContain('at most 5');
    expect(parsePageRange('1-3', 80, 3).pages).toEqual([1, 2, 3]);
  });

  it('falls back to the default limit when the limit is invalid', () => {
    expect(parsePageRange('', 51, 0).error).toContain('51');
    expect(parsePageRange('', 51, Number.NaN).error).toContain('51');
  });

  it('reports pages past the end, with the right noun', () => {
    expect(parsePageRange('11', 10).error).toContain('10 pages');
    expect(parsePageRange('1-11', 10).error).toContain('Page 11');
    expect(parsePageRange('2', 1).error).toContain('1 page.');
    expect(parsePageRange('10', 10).error).toBeNull();
  });

  it('reports malformed input instead of throwing', () => {
    expect(parsePageRange('0', 10).error).toContain('start at 1');
    expect(parsePageRange('0-3', 10).error).toContain('start at 1');
    expect(parsePageRange('3-1', 10).error).toContain('backwards');
    expect(parsePageRange('1,,2', 10).error).toContain('empty entry');
    expect(parsePageRange('1,', 10).error).toContain('empty entry');
    for (const bad of ['a', '1-', '-2', '1-2-3', '1.5', '١٢', 'all', '1;2']) {
      const result = parsePageRange(bad, 10);
      expect(result.pages).toEqual([]);
      expect(result.error).not.toBeNull();
    }
    expect(parsePageRange('99999999999999999999', 10).error).not.toBeNull();
  });

  it('asks for a PDF first when the page count is not usable', () => {
    for (const total of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(parsePageRange('1', total).error).toContain('Open a PDF');
    }
  });
});

// --- results ----------------------------------------------------------------------------------

describe('countWordsAndLines', () => {
  it('counts words and non-empty lines', () => {
    expect(countWordsAndLines('one two\n\nthree')).toEqual({ words: 3, lines: 2 });
    expect(countWordsAndLines('  a  ')).toEqual({ words: 1, lines: 1 });
  });

  it('returns zeros for empty, blank and non-string input', () => {
    expect(countWordsAndLines('')).toEqual({ words: 0, lines: 0 });
    expect(countWordsAndLines(' \n\t ')).toEqual({ words: 0, lines: 0 });
    expect(countWordsAndLines(undefined as unknown as string)).toEqual({ words: 0, lines: 0 });
  });
});

describe('meanConfidence', () => {
  it('averages finite confidences and ignores the rest', () => {
    expect(meanConfidence([{ confidence: 80 }, { confidence: 90 }])).toBe(85);
    expect(meanConfidence([{ confidence: 80 }, { confidence: Number.NaN }, { confidence: Number.POSITIVE_INFINITY }])).toBe(80);
  });

  it('is null with nothing usable', () => {
    expect(meanConfidence([])).toBeNull();
    expect(meanConfidence([{ confidence: Number.NaN }])).toBeNull();
  });
});

describe('page results', () => {
  it('builds an OCR page result with counts and confidence', () => {
    const lines = [mono('hello world', 0, 20), mono('again', 0, 40)];
    expect(makeOcrPageResult(2, 'hello world\nagain', lines)).toEqual({
      pageNumber: 2,
      source: 'ocr',
      text: 'hello world\nagain',
      words: 3,
      lines: 2,
      confidence: 90,
    });
  });

  it('has no confidence for an empty page or one with only NaN confidences', () => {
    expect(makeOcrPageResult(1, '', [])).toMatchObject({ words: 0, lines: 0, confidence: null });
    const nan: OcrLine = { ...mono('word', 0, 20), words: [{ text: 'word', confidence: Number.NaN, bbox: { x0: 0, y0: 0, x1: 1, y1: 1 } }] };
    expect(makeOcrPageResult(1, 'word', [nan]).confidence).toBeNull();
  });

  it('builds a text-layer page result without confidence', () => {
    expect(makeTextLayerPageResult(4, 'some text here')).toEqual({
      pageNumber: 4,
      source: 'text-layer',
      text: 'some text here',
      words: 3,
      lines: 1,
      confidence: null,
    });
  });
});

describe('hasUsableTextLayer', () => {
  it('needs the minimum number of non-space characters', () => {
    expect(hasUsableTextLayer('a'.repeat(MIN_TEXT_LAYER_CHARS - 1))).toBe(false);
    expect(hasUsableTextLayer('a'.repeat(MIN_TEXT_LAYER_CHARS))).toBe(true);
  });

  it('does not count whitespace, and rejects empty and non-string input', () => {
    expect(hasUsableTextLayer(`${' \n\t'.repeat(50)}abc`)).toBe(false);
    expect(hasUsableTextLayer('')).toBe(false);
    expect(hasUsableTextLayer(undefined as unknown as string)).toBe(false);
  });
});

describe('buildOutput', () => {
  const page = (pageNumber: number, source: PageResult['source'], body: string): PageResult => ({
    pageNumber,
    source,
    text: body,
    words: body === '' ? 0 : 1,
    lines: body === '' ? 0 : 1,
    confidence: null,
  });

  it('is just the text for a single image', () => {
    expect(buildOutput([page(1, 'ocr', 'hello')], false)).toBe('hello');
    expect(buildOutput([], false)).toBe('');
    expect(buildOutput([page(1, 'ocr', '')], false)).toBe('');
  });

  it('separates PDF pages and says where each came from', () => {
    expect(buildOutput([page(1, 'text-layer', 'first'), page(3, 'ocr', 'third')], true)).toBe(
      '--- Page 1 (text layer) ---\nfirst\n\n--- Page 3 (OCR) ---\nthird',
    );
  });

  it('marks a page with no text', () => {
    expect(buildOutput([page(2, 'ocr', '')], true)).toBe('--- Page 2 (OCR, no text found) ---');
    expect(buildOutput([], true)).toBe('');
  });
});

describe('summarize', () => {
  const ocr = (pageNumber: number, words: number, confidence: number | null): PageResult => ({
    pageNumber,
    source: 'ocr',
    text: 'x',
    words,
    lines: 1,
    confidence,
  });

  it('is all zeros, with no confidence, for no pages', () => {
    expect(summarize([])).toEqual({ pages: 0, ocrPages: 0, textLayerPages: 0, words: 0, lines: 0, confidence: null, lowConfidencePages: [] });
  });

  it('weights confidence by word count and flags low-confidence pages', () => {
    const result = summarize([ocr(1, 10, 90), ocr(2, 10, 40), ocr(3, 30, 80)]);
    expect(result.confidence).toBeCloseTo((900 + 400 + 2400) / 50, 6);
    expect(result.lowConfidencePages).toEqual([2]);
    expect(result).toMatchObject({ pages: 3, ocrPages: 3, textLayerPages: 0, words: 50, lines: 3 });
  });

  it('flags a page strictly below the threshold only', () => {
    expect(summarize([ocr(1, 5, LOW_CONFIDENCE_THRESHOLD)]).lowConfidencePages).toEqual([]);
    expect(summarize([ocr(1, 5, LOW_CONFIDENCE_THRESHOLD - 0.1)]).lowConfidencePages).toEqual([1]);
  });

  it('counts text-layer pages in totals but not in confidence', () => {
    const layer = makeTextLayerPageResult(1, 'plenty of words on this page');
    expect(layer.words).toBe(6);
    const result = summarize([layer, ocr(2, 10, 70)]);
    expect(result).toMatchObject({ pages: 2, ocrPages: 1, textLayerPages: 1, words: 16, confidence: 70 });
  });

  it('copes with OCR pages that have zero words or a NaN or null confidence', () => {
    const result = summarize([ocr(1, 0, null), ocr(2, 5, Number.NaN), ocr(3, 0, 0)]);
    expect(result.confidence).toBeNull();
    expect(result.lowConfidencePages).toEqual([]);
    expect(result).toMatchObject({ ocrPages: 3, words: 5 });
  });
});

describe('outputFileName', () => {
  it('swaps the extension for .txt', () => {
    expect(outputFileName('report.png')).toBe('report.txt');
    expect(outputFileName('my.scan.final.pdf')).toBe('my.scan.final.txt');
  });

  it('falls back when there is no usable name', () => {
    for (const bad of [null, undefined, '', '.png', '   ', '...']) expect(outputFileName(bad)).toBe('ocr-text.txt');
  });

  it('removes unsafe characters, edge dots and spaces, and long names', () => {
    expect(outputFileName('a/b:c*d.png')).toBe('a_b_c_d.txt');
    expect(outputFileName(' spaced .png')).toBe('spaced.txt');
    expect(outputFileName('tab\tname.png')).toBe('tab_name.txt');
    expect(outputFileName(`${'x'.repeat(200)}.png`)).toBe(`${'x'.repeat(80)}.txt`);
  });
});

// --- progress ---------------------------------------------------------------------------------

describe('statusToStage', () => {
  it('maps the statuses tesseract.js reports', () => {
    expect(statusToStage('loading tesseract core')).toBe('engine');
    expect(statusToStage('loaded tesseract core')).toBe('engine');
    expect(statusToStage('loading language traineddata')).toBe('language');
    expect(statusToStage('loading language traineddata (from cache)')).toBe('language');
    expect(statusToStage('initializing tesseract')).toBe('language');
    expect(statusToStage('initializing api')).toBe('language');
    expect(statusToStage('recognizing text')).toBe('recognizing');
    expect(statusToStage('Recognizing Text')).toBe('recognizing');
  });

  it('ignores unknown and non-string statuses', () => {
    for (const status of ['', 'something else', undefined, null, 5, {}]) expect(statusToStage(status)).toBeNull();
  });
});

describe('overallProgress', () => {
  const at = (partial: Partial<OcrProgress>): OcrProgress => ({
    stage: 'recognizing',
    fraction: 0,
    pageIndex: 1,
    pageCount: 1,
    pageNumber: null,
    ...partial,
  });

  it('gives the engine and language the first tenth', () => {
    expect(overallProgress(at({ stage: 'engine', fraction: 0 }))).toBe(0);
    expect(overallProgress(at({ stage: 'engine', fraction: 1 }))).toBeCloseTo(0.05, 6);
    expect(overallProgress(at({ stage: 'language', fraction: 1 }))).toBeCloseTo(0.1, 6);
    expect(overallProgress(at({ stage: 'text-layer', fraction: 1 }))).toBeCloseTo(0.1, 6);
  });

  it('shares the rest between pages', () => {
    expect(overallProgress(at({ pageCount: 2, pageIndex: 1, fraction: 1 }))).toBeCloseTo(0.55, 6);
    expect(overallProgress(at({ pageCount: 2, pageIndex: 2, fraction: 1 }))).toBeCloseTo(1, 6);
    expect(overallProgress(at({ pageCount: 2, pageIndex: 2, fraction: 0 }))).toBeGreaterThan(0.55);
  });

  it('moves forward through the stages of one page', () => {
    const stages = (['rendering', 'preparing', 'recognizing'] as const).map((stage) => overallProgress(at({ stage, fraction: 1 })));
    expect(stages[0]).toBeLessThanOrEqual(stages[1] ?? 0);
    expect(stages[1]).toBeLessThanOrEqual(stages[2] ?? 0);
  });

  it('stays within 0–1 for unknown, out-of-range and NaN values', () => {
    for (const fraction of [null, -3, 7, Number.NaN]) {
      const value = overallProgress(at({ fraction, pageIndex: 99, pageCount: 0 }));
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });
});

describe('describeProgress', () => {
  const at = (partial: Partial<OcrProgress>): OcrProgress => ({
    stage: 'recognizing',
    fraction: 0.5,
    pageIndex: 1,
    pageCount: 1,
    pageNumber: null,
    ...partial,
  });

  it('describes every stage', () => {
    expect(describeProgress(at({ stage: 'engine' }))).toBe('Loading the OCR engine · 50%');
    expect(describeProgress(at({ stage: 'language' }))).toBe('Loading language data · 50%');
    expect(describeProgress(at({ stage: 'text-layer' }))).toContain('already have text');
    expect(describeProgress(at({ stage: 'rendering' }))).toBe('Rendering the image');
    expect(describeProgress(at({ stage: 'preparing' }))).toBe('Preparing the image');
    expect(describeProgress(at({ stage: 'recognizing' }))).toBe('Recognising text · 50%');
  });

  it('names the page for multi-page runs', () => {
    expect(describeProgress(at({ pageIndex: 2, pageCount: 5, pageNumber: 7 }))).toBe('Recognising page 2 of 5 (PDF page 7) · 50%');
    expect(describeProgress(at({ stage: 'rendering', pageIndex: 1, pageCount: 3, pageNumber: null }))).toBe('Rendering page 1 of 3');
  });

  it('leaves out the percentage when it is unknown, NaN or out of range', () => {
    expect(describeProgress(at({ fraction: null }))).toBe('Recognising text');
    expect(describeProgress(at({ fraction: Number.NaN }))).toBe('Recognising text');
    expect(describeProgress(at({ fraction: 4 }))).toBe('Recognising text · 100%');
  });
});

describe('limits', () => {
  it('keeps the caps consistent with each other', () => {
    expect(MAX_CANVAS_SIDE * MAX_CANVAS_SIDE).toBeGreaterThan(MAX_CANVAS_PIXELS);
    expect(MAX_PDF_BYTES).toBeGreaterThan(MAX_IMAGE_BYTES);
    expect(MAX_PAGES_PER_RUN).toBe(50);
  });
});
