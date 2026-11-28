/**
 * Pure Base64 / Data URI image encoder, magic-byte MIME detector, HTML/CSS snippet
 * generator, and Base64-to-image decoder. No React, no DOM APIs, never throws on user input.
 */

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export interface EncodedImageSnippets {
  rawBase64: string;
  dataUri: string;
  htmlImgTag: string;
  cssBackgroundRule: string;
  base64ByteLength: number;
}

export interface DecodedBase64Image {
  bytes: Uint8Array<ArrayBuffer> | null;
  mimeType: string;
  extension: string;
  error: string | null;
}

/** Chunk-safe Base64 encoder that avoids `btoa` stack-overflow limits on multi-MB images. */
export function encodeBytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? (bytes[i + 1] ?? 0) : 0;
    const b2 = hasB2 ? (bytes[i + 2] ?? 0) : 0;

    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triplet >> 18) & 0x3f];
    out += BASE64_ALPHABET[(triplet >> 12) & 0x3f];
    out += hasB1 ? BASE64_ALPHABET[(triplet >> 6) & 0x3f] : '=';
    out += hasB2 ? BASE64_ALPHABET[triplet & 0x3f] : '=';
  }
  return out;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildEncodedImageSnippets(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  width?: number,
  height?: number,
): EncodedImageSnippets {
  const safeMime = mimeType.trim().toLowerCase().startsWith('image/')
    ? mimeType.trim().toLowerCase()
    : 'image/png';
  const rawBase64 = encodeBytesToBase64(bytes);
  const dataUri = `data:${safeMime};base64,${rawBase64}`;
  const alt = escapeHtmlAttr(fileName.replace(/\.[^.]+$/, '') || 'Image');
  const dimsAttr =
    width && height && width > 0 && height > 0 ? ` width="${width}" height="${height}"` : '';

  const htmlImgTag = `<img\n  src="${dataUri}"\n  alt="${alt}"${dimsAttr}\n  loading="lazy"\n/>`;
  const cssBackgroundRule = `.embedded-image {\n  background-image: url("${dataUri}");\n  background-repeat: no-repeat;\n  background-size: contain;\n}`;

  return {
    rawBase64,
    dataUri,
    htmlImgTag,
    cssBackgroundRule,
    base64ByteLength: rawBase64.length,
  };
}

/** Detects common image MIME types from magic header bytes. */
export function detectImageMimeFromBytes(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return { mime: 'image/png', ext: 'png' };
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 && // G
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x38
  ) {
    return { mime: 'image/gif', ext: 'gif' };
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { mime: 'image/bmp', ext: 'bmp' };
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x01 &&
    bytes[3] === 0x00
  ) {
    return { mime: 'image/x-icon', ext: 'ico' };
  }

  // Check leading UTF-8 text for <svg or <?xml ... <svg
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 512)))
    .trimStart()
    .toLowerCase();
  if (headText.startsWith('<svg') || (headText.startsWith('<?xml') && headText.includes('<svg'))) {
    return { mime: 'image/svg+xml', ext: 'svg' };
  }

  return null;
}

function extensionForMime(mime: string): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'image/bmp':
      return 'bmp';
    case 'image/svg+xml':
      return 'svg';
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return 'ico';
    default:
      return 'bin';
  }
}

/** Decodes a Data URI or raw Base64 payload into validated image bytes. Never throws. */
export function decodeBase64ToImage(input: string): DecodedBase64Image {
  const trimmed = input.trim();
  if (!trimmed) {
    return { bytes: null, mimeType: '', extension: '', error: null };
  }

  let declaredMime: string | null = null;
  let base64Body = trimmed;

  if (trimmed.toLowerCase().startsWith('data:')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx === -1) {
      return {
        bytes: null,
        mimeType: '',
        extension: '',
        error: 'Malformed Data URI: missing comma separator after "data:..." header.',
      };
    }
    const header = trimmed.slice(5, commaIdx).trim();
    base64Body = trimmed.slice(commaIdx + 1);
    const parts = header.split(';').map((s) => s.trim().toLowerCase());
    const mimeCandidate = parts[0] ?? '';
    if (mimeCandidate && !mimeCandidate.startsWith('image/')) {
      return {
        bytes: null,
        mimeType: '',
        extension: '',
        error: `Data URI MIME type "${mimeCandidate}" is not an image/* type.`,
      };
    }
    if (!parts.includes('base64')) {
      return {
        bytes: null,
        mimeType: '',
        extension: '',
        error: 'Only ";base64" Data URIs are supported here.',
      };
    }
    declaredMime = mimeCandidate || null;
  }

  // Strip whitespace and normalize URL-safe Base64 characters
  const compact = base64Body.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!compact) {
    return {
      bytes: null,
      mimeType: '',
      extension: '',
      error: 'Base64 payload is empty.',
    };
  }

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
    return {
      bytes: null,
      mimeType: '',
      extension: '',
      error: 'Invalid Base64 characters detected. Paste a valid Base64 string or data:image/... URI.',
    };
  }

  const padded =
    compact.length % 4 === 0 ? compact : compact + '='.repeat(4 - (compact.length % 4));
  if (padded.length % 4 !== 0) {
    return {
      bytes: null,
      mimeType: '',
      extension: '',
      error: 'Invalid Base64 length.',
    };
  }

  try {
    const binary = atob(padded);
    const buffer = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    const detected = detectImageMimeFromBytes(bytes);
    const mimeType = detected?.mime ?? declaredMime ?? '';
    if (!mimeType) {
      return {
        bytes: null,
        mimeType: '',
        extension: '',
        error:
          'Decoded bytes do not match a recognized image header (PNG, JPEG, WebP, GIF, BMP, ICO, or SVG).',
      };
    }

    return {
      bytes,
      mimeType,
      extension: detected?.ext ?? extensionForMime(mimeType),
      error: null,
    };
  } catch {
    return {
      bytes: null,
      mimeType: '',
      extension: '',
      error: 'Failed to decode Base64 payload.',
    };
  }
}
