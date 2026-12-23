// Checks on an image file's header, before it is decoded (D38 style): its kind, its pixel size, and
// whether a tool may open it. Shared by the canvas editors (Text to Image, Photo Collage; D72).
// Pure: it reads bytes it is given.

function u16le(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}
function u24le(bytes: Uint8Array, at: number): number {
  return u16le(bytes, at) | ((bytes[at + 2] ?? 0) << 16);
}
function u32le(bytes: Uint8Array, at: number): number {
  return (u16le(bytes, at) | (u16le(bytes, at + 2) << 16)) >>> 0;
}
function u32be(bytes: Uint8Array, at: number): number {
  return (((bytes[at] ?? 0) << 24) | ((bytes[at + 1] ?? 0) << 16) | ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0)) >>> 0;
}
function ascii(bytes: Uint8Array, at: number, length: number): string {
  return String.fromCharCode(...Array.from(bytes.subarray(at, at + length)));
}

/** The width and height of an ISO base media image (AVIF, HEIC): the largest `ispe` box in the header. */
function sniffIsoSize(bytes: Uint8Array): { width: number; height: number } | null {
  let best: { width: number; height: number } | null = null;
  // An `ispe` box is: size (4) 'ispe' (4) version and flags (4) width (4) height (4).
  for (let at = 4; at + 16 <= bytes.length; at += 1) {
    if (bytes[at] !== 0x69 || bytes[at + 1] !== 0x73 || bytes[at + 2] !== 0x70 || bytes[at + 3] !== 0x65) continue;
    const width = u32be(bytes, at + 8);
    const height = u32be(bytes, at + 12);
    if (width > 0 && height > 0 && (best === null || width * height > best.width * best.height)) best = { width, height };
  }
  return best;
}

/** Reads the pixel size from a PNG, JPEG, GIF, BMP, WebP, AVIF or HEIC header without decoding it; null if not one of those. */
export function sniffImageSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
  if (bytes.length >= 10 && ascii(bytes, 0, 3) === 'GIF') return { width: u16le(bytes, 6), height: u16le(bytes, 8) };
  if (bytes.length >= 26 && ascii(bytes, 0, 2) === 'BM') return { width: u16le(bytes, 18) | (u16le(bytes, 20) << 16), height: Math.abs((u16le(bytes, 22) | (u16le(bytes, 24) << 16)) | 0) };
  if (bytes.length >= 30 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const kind = ascii(bytes, 12, 4);
    if (kind === 'VP8X') return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
    if (kind === 'VP8 ') return { width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = (bytes[21] ?? 0) | ((bytes[22] ?? 0) << 8) | ((bytes[23] ?? 0) << 16) | ((bytes[24] ?? 0) << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (bytes.length >= 32 && ascii(bytes, 4, 4) === 'ftyp') return sniffIsoSize(bytes);
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) {
        at += 1;
        continue;
      }
      const marker = bytes[at + 1] ?? 0;
      if (marker === 0xff) {
        at += 1;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: ((bytes[at + 5] ?? 0) << 8) | (bytes[at + 6] ?? 0), width: ((bytes[at + 7] ?? 0) << 8) | (bytes[at + 8] ?? 0) };
      }
      const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
      at += 2 + Math.max(length, 2);
    }
  }
  return null;
}

export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'avif' | 'heic';

const AVIF_BRANDS = new Set(['avif', 'avis']);
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);
/** The size of the DIB header that follows a BMP file header; anything else is not a BMP. */
const BMP_HEADER_SIZES = new Set([12, 40, 52, 56, 64, 108, 124]);

/** What a file really is, from its first bytes (not its name or declared type); null if it is not a picture format this knows. */
export function sniffImageKind(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 6 && ascii(bytes, 0, 4) === 'GIF8') return 'gif';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  if (bytes.length >= 26 && ascii(bytes, 0, 2) === 'BM' && BMP_HEADER_SIZES.has(u32le(bytes, 14))) return 'bmp';
  if (bytes.length >= 16 && ascii(bytes, 4, 4) === 'ftyp') {
    // The major brand, then the compatible brands, each four letters, up to the end of the `ftyp` box.
    const boxEnd = Math.min(bytes.length, Math.max(16, u32be(bytes, 0)));
    const brands = [ascii(bytes, 8, 4)];
    for (let at = 16; at + 4 <= boxEnd; at += 4) brands.push(ascii(bytes, at, 4));
    if (brands.some((brand) => AVIF_BRANDS.has(brand))) return 'avif';
    if (brands.some((brand) => HEIC_BRANDS.has(brand))) return 'heic';
  }
  return null;
}

const KIND_MIME: Record<ImageKind, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
};

export function mimeForKind(kind: ImageKind): string {
  return KIND_MIME[kind];
}

/** What a tool accepts, and the wording of the messages when a file is turned down. */
export interface ImageFileRules {
  /** MIME types the tool can open. */
  types: readonly string[];
  /** For the "not a picture" message: "a PNG, JPEG, WebP, GIF or BMP picture". */
  typeLabel: string;
  /** For the size message: "a background picture", "a photo". */
  noun: string;
  maxBytes: number;
  maxPixels: number;
}

/** A plain-language problem with a candidate image file, or null if it may be decoded. `header` is `sniffImageSize` of its first bytes. */
export function imageFileProblem(file: { name: string; type: string; size: number }, header: { width: number; height: number } | null, rules: ImageFileRules): string | null {
  if (!rules.types.includes(file.type)) return `${file.name} is not ${rules.typeLabel}.`;
  if (file.size > rules.maxBytes) return `${file.name} is ${(file.size / 1048576).toFixed(0)} MB. The limit for ${rules.noun} is ${rules.maxBytes / 1048576} MB.`;
  if (file.size === 0) return `${file.name} is empty.`;
  if (!header || !(header.width > 0) || !(header.height > 0)) return `${file.name} could not be read as a picture. It may be damaged.`;
  const pixels = header.width * header.height;
  if (pixels > rules.maxPixels) return `${file.name} is ${header.width} × ${header.height} px (${(pixels / 1_000_000).toFixed(1)} MP). The limit is ${rules.maxPixels / 1_000_000} MP; shrink it first.`;
  return null;
}
