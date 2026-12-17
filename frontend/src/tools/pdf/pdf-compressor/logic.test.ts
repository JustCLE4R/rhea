import { describe, expect, it } from 'vitest';
import {
  DPI_RANGE,
  MAX_IMAGE_PIXELS,
  MAX_PAGES_AS_IMAGES,
  MAX_PAGE_PIXELS,
  MAX_PAGE_SIDE_PX,
  MAX_PDF_FILE_BYTES,
  MIN_IMAGE_BYTES,
  PRESETS,
  QUALITY_RANGE,
  checkInputFile,
  checkPagesAsImagesLimit,
  classifyImage,
  clampSettings,
  compressedFileName,
  computeSavings,
  describeLoadError,
  describeSkips,
  formatPercent,
  hasPdfMagicBytes,
  keepIfSmaller,
  matchingPreset,
  maxLongSidePx,
  planPageRender,
  readJpegInfo,
  targetImageSize,
  totalSkipped,
  undoPngPredictor,
  type ImageInfo,
} from './logic';

const text = (s: string) => new TextEncoder().encode(s);

function image(over: Partial<ImageInfo> = {}): ImageInfo {
  return {
    width: 1000,
    height: 800,
    bitsPerComponent: 8,
    colour: 'rgb',
    filter: 'flate',
    isImageMask: false,
    hasDecode: false,
    hasHardMask: false,
    isMaskOfOther: false,
    byteLength: 200_000,
    ...over,
  };
}

describe('presets and settings', () => {
  it('has the documented Small, Balanced and High quality values', () => {
    expect(PRESETS.small).toEqual({ dpi: 100, quality: 55 });
    expect(PRESETS.balanced).toEqual({ dpi: 150, quality: 72 });
    expect(PRESETS.high).toEqual({ dpi: 220, quality: 85 });
  });

  it('orders presets from smallest to best looking', () => {
    expect(PRESETS.small.dpi).toBeLessThan(PRESETS.balanced.dpi);
    expect(PRESETS.balanced.dpi).toBeLessThan(PRESETS.high.dpi);
    expect(PRESETS.small.quality).toBeLessThan(PRESETS.balanced.quality);
    expect(PRESETS.balanced.quality).toBeLessThan(PRESETS.high.quality);
  });

  it('clamps advanced values into range and survives NaN', () => {
    expect(clampSettings({ dpi: 10, quality: 1 })).toEqual({
      dpi: DPI_RANGE.min,
      quality: QUALITY_RANGE.min,
    });
    expect(clampSettings({ dpi: 9999, quality: 500 })).toEqual({
      dpi: DPI_RANGE.max,
      quality: QUALITY_RANGE.max,
    });
    expect(clampSettings({ dpi: 149.6, quality: 72.4 })).toEqual({ dpi: 150, quality: 72 });
    expect(clampSettings({ dpi: Number.NaN, quality: Number.NaN })).toEqual(PRESETS.balanced);
  });

  it('names the matching preset, or null once tuned by hand', () => {
    expect(matchingPreset(PRESETS.high)).toBe('high');
    expect(matchingPreset({ dpi: 150, quality: 73 })).toBeNull();
  });
});

describe('input checks', () => {
  it('recognises the %PDF- header, even after a few junk bytes', () => {
    expect(hasPdfMagicBytes(new Uint8Array())).toBe(false);
    expect(hasPdfMagicBytes(text('PK\u0003\u0004'))).toBe(false);
    expect(hasPdfMagicBytes(text('%PDF-1.7\n'))).toBe(true);
    expect(hasPdfMagicBytes(text('  \n%PDF-1.4'))).toBe(true);
  });

  it('refuses empty, non-PDF and oversized files with plain messages', () => {
    expect(checkInputFile('a.pdf', new Uint8Array())).toMatch(/empty/);
    expect(checkInputFile('a.pdf', text('hello there, not a pdf'))).toMatch(/not a PDF/);
    expect(checkInputFile('a.pdf', text('%PDF-1.4 ok'))).toBeNull();
    const big = { byteLength: MAX_PDF_FILE_BYTES + 1 } as unknown as Uint8Array;
    expect(checkInputFile('big.pdf', big)).toMatch(/larger than 50 MiB/);
    const edge = { byteLength: MAX_PDF_FILE_BYTES, 0: 0 } as unknown as Uint8Array;
    expect(checkInputFile('edge.pdf', edge)).not.toMatch(/larger than/);
  });

  it('words encrypted and damaged files differently', () => {
    expect(describeLoadError(new Error('Input document to `PDFDocument.load` is encrypted'), 'x.pdf')).toMatch(
      /password-protected/,
    );
    expect(describeLoadError(new Error('Failed to parse PDF document'), 'x.pdf')).toMatch(/damaged/);
    expect(describeLoadError('weird', 'x.pdf')).toMatch(/damaged/);
  });
});

describe('Pages as images caps', () => {
  it('allows up to the page cap and refuses beyond it', () => {
    expect(checkPagesAsImagesLimit(1)).toBeNull();
    expect(checkPagesAsImagesLimit(MAX_PAGES_AS_IMAGES)).toBeNull();
    expect(checkPagesAsImagesLimit(MAX_PAGES_AS_IMAGES + 1)).toMatch(/Keep text/);
  });

  it('renders an A4 page at the wanted dpi', () => {
    const plan = planPageRender(595, 842, 150);
    expect(plan.reducedToDpi).toBeNull();
    expect(plan.widthPx).toBe(Math.round((595 * 150) / 72));
    expect(plan.heightPx).toBe(Math.round((842 * 150) / 72));
  });

  it('lowers the dpi for pages that would break the pixel or side cap', () => {
    const poster = planPageRender(2384, 3370, 220); // A0
    expect(poster.reducedToDpi).not.toBeNull();
    expect(poster.widthPx).toBeLessThanOrEqual(MAX_PAGE_SIDE_PX);
    expect(poster.heightPx).toBeLessThanOrEqual(MAX_PAGE_SIDE_PX);
    expect(poster.widthPx * poster.heightPx).toBeLessThanOrEqual(MAX_PAGE_PIXELS * 1.01);
  });

  it('copes with zero, negative and non-finite page sizes', () => {
    for (const [w, h] of [
      [0, 0],
      [-5, 10],
      [Number.NaN, Number.POSITIVE_INFINITY],
    ] as const) {
      const plan = planPageRender(w, h, 150);
      expect(plan.widthPx).toBeGreaterThanOrEqual(1);
      expect(plan.heightPx).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(plan.scale)).toBe(true);
    }
  });
});

describe('which images may be redone', () => {
  it('accepts a plain RGB or gray image of a useful size', () => {
    expect(classifyImage(image())).toEqual({ eligible: true });
    expect(classifyImage(image({ colour: 'gray' }))).toEqual({ eligible: true });
    expect(classifyImage(image({ filter: 'dct', bitsPerComponent: null, jpegComponents: 3 }))).toEqual({
      eligible: true,
    });
    expect(classifyImage(image({ filter: 'none' }))).toEqual({ eligible: true });
  });

  it.each([
    ['image masks', { isImageMask: true }, 'image-mask'],
    ['soft-mask targets', { isMaskOfOther: true }, 'mask'],
    ['hard masks', { hasHardMask: true }, 'mask'],
    ['Decode arrays', { hasDecode: true }, 'decode-array'],
    ['1-bit images', { bitsPerComponent: 1 }, 'bit-depth'],
    ['16-bit images', { bitsPerComponent: 16 }, 'bit-depth'],
    ['flate with no depth', { bitsPerComponent: null }, 'bit-depth'],
    ['CMYK', { colour: 'cmyk' }, 'colour-space'],
    ['Indexed', { colour: 'indexed' }, 'colour-space'],
    ['other colour spaces', { colour: 'other' }, 'colour-space'],
    ['JPEG 2000 and others', { filter: 'other' }, 'filter'],
    ['JPEG with 4 components', { filter: 'dct', bitsPerComponent: 8, jpegComponents: 4 }, 'colour-space'],
    ['RGB marked but 1-component JPEG', { filter: 'dct', jpegComponents: 1 }, 'colour-space'],
    ['tiny data', { byteLength: MIN_IMAGE_BYTES - 1 }, 'too-small'],
    ['huge pixel counts', { width: 10_000, height: MAX_IMAGE_PIXELS / 10_000 + 1 }, 'too-large'],
    ['zero width', { width: 0 }, 'unreadable'],
    ['negative height', { height: -3 }, 'unreadable'],
  ] as const)('skips %s', (_label, over, reason) => {
    expect(classifyImage(image(over))).toEqual({ eligible: false, reason });
  });

  it('accepts exactly the size thresholds', () => {
    expect(classifyImage(image({ byteLength: MIN_IMAGE_BYTES }))).toEqual({ eligible: true });
    expect(classifyImage(image({ width: 10_000, height: MAX_IMAGE_PIXELS / 10_000 }))).toEqual({
      eligible: true,
    });
  });

  it('tallies and words the skips', () => {
    const counts = { 'image-mask': 2, 'too-small': 1 };
    expect(totalSkipped(counts)).toBe(3);
    expect(describeSkips(counts)).toBe('2 stencil masks, 1 already tiny');
    expect(describeSkips({})).toBe('');
    expect(totalSkipped({})).toBe(0);
  });
});

describe('sizes', () => {
  it('limits the long side and keeps the aspect ratio, never enlarging', () => {
    expect(targetImageSize(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500, resized: true });
    expect(targetImageSize(3000, 4000, 2000)).toEqual({ width: 1500, height: 2000, resized: true });
    expect(targetImageSize(800, 600, 2000)).toEqual({ width: 800, height: 600, resized: false });
    expect(targetImageSize(2000, 10, 1000)).toEqual({ width: 1000, height: 5, resized: true });
    expect(targetImageSize(5000, 1, 10).height).toBe(1);
  });

  it('ignores a missing or nonsense limit', () => {
    expect(targetImageSize(800, 600, 0).resized).toBe(false);
    expect(targetImageSize(800, 600, Number.NaN).resized).toBe(false);
    expect(targetImageSize(0, 0, 100).resized).toBe(false);
  });

  it('derives the pixel limit from dpi and the longest page', () => {
    expect(maxLongSidePx(150, 842)).toBe(1754);
    expect(maxLongSidePx(72, 100)).toBe(100);
    expect(maxLongSidePx(150, 0)).toBe(1);
  });
});

describe('keep only if smaller', () => {
  it('replaces only a strictly smaller image', () => {
    expect(keepIfSmaller(1000, 999)).toBe(true);
    expect(keepIfSmaller(1000, 1000)).toBe(false);
    expect(keepIfSmaller(1000, 1001)).toBe(false);
  });

  it('never accepts an empty result', () => {
    expect(keepIfSmaller(1000, 0)).toBe(false);
    expect(keepIfSmaller(0, 0)).toBe(false);
  });
});

describe('savings maths', () => {
  it('reports bytes and percent saved', () => {
    expect(computeSavings(1000, 250)).toEqual({ savedBytes: 750, percent: 75, smaller: true });
    expect(computeSavings(3, 2).percent).toBe(33.3);
    expect(formatPercent(75)).toBe('75.0%');
  });

  it('says a larger or equal result is not smaller', () => {
    expect(computeSavings(1000, 1200)).toEqual({ savedBytes: -200, percent: -20, smaller: false });
    expect(computeSavings(1000, 1000)).toEqual({ savedBytes: 0, percent: 0, smaller: false });
  });

  it('copes with zero bytes either side', () => {
    expect(computeSavings(0, 0)).toEqual({ savedBytes: 0, percent: 0, smaller: false });
    expect(computeSavings(0, 500).smaller).toBe(false);
    expect(computeSavings(1000, 0).smaller).toBe(false);
  });

  it('prints a negligible change as 0.0%', () => {
    expect(formatPercent(-0.01)).toBe('0.0%');
  });
});

describe('file names', () => {
  it('appends -compressed.pdf and drops the old extension', () => {
    expect(compressedFileName('report.pdf')).toBe('report-compressed.pdf');
    expect(compressedFileName('Report.PDF')).toBe('Report-compressed.pdf');
    expect(compressedFileName('my notes')).toBe('my notes-compressed.pdf');
    expect(compressedFileName('a.b.pdf')).toBe('a.b-compressed.pdf');
  });

  it('cleans unsafe characters and falls back when nothing is left', () => {
    expect(compressedFileName('a/b\\c:d*e?.pdf')).toBe('a-b-c-d-e-compressed.pdf');
    expect(compressedFileName('')).toBe('document-compressed.pdf');
    expect(compressedFileName('.pdf')).toBe('document-compressed.pdf');
    expect(compressedFileName('   ')).toBe('document-compressed.pdf');
    expect(compressedFileName('x'.repeat(500)).length).toBeLessThan(140);
  });
});

describe('JPEG header', () => {
  const jpeg = (components: number, w: number, h: number) =>
    Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255,
      w >> 8, w & 255, components,
    ]);

  it('reads size and component count from the SOF marker', () => {
    expect(readJpegInfo(jpeg(3, 640, 480))).toEqual({ width: 640, height: 480, components: 3 });
    expect(readJpegInfo(jpeg(4, 10, 20))?.components).toBe(4);
  });

  it('returns null for anything that is not a JPEG', () => {
    expect(readJpegInfo(new Uint8Array())).toBeNull();
    expect(readJpegInfo(text('not a jpeg at all'))).toBeNull();
    expect(readJpegInfo(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
  });
});

describe('PNG predictor', () => {
  it('undoes Sub, Up, Average and Paeth rows', () => {
    // 2 pixels per row, 1 byte per pixel; rows use filters 1, 2, 3, 4 in turn.
    const rows = [
      [10, 20],
      [11, 22],
      [15, 30],
      [16, 33],
    ];
    const encoded: number[] = [];
    let prev = [0, 0];
    rows.forEach((row, r) => {
      const filter = r + 1;
      encoded.push(filter);
      row.forEach((v, i) => {
        const a = i > 0 ? (row[i - 1] ?? 0) : 0;
        const b = prev[i] ?? 0;
        const c = i > 0 ? (prev[i - 1] ?? 0) : 0;
        let predicted: number;
        if (filter === 1) predicted = a;
        else if (filter === 2) predicted = b;
        else if (filter === 3) predicted = (a + b) >> 1;
        else {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        encoded.push((v - predicted) & 255);
      });
      prev = row;
    });
    expect(Array.from(undoPngPredictor(Uint8Array.from(encoded), 2, 1) ?? [])).toEqual(rows.flat());
  });

  it('returns null for data that does not fit the geometry', () => {
    expect(undoPngPredictor(new Uint8Array(), 2, 1)).toBeNull();
    expect(undoPngPredictor(Uint8Array.from([0, 1, 2, 3]), 2, 1)).toBeNull();
    expect(undoPngPredictor(Uint8Array.from([9, 1, 2]), 2, 1)).toBeNull();
    expect(undoPngPredictor(Uint8Array.from([0, 1]), 0, 1)).toBeNull();
  });
});
