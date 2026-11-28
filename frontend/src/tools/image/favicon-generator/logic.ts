/**
 * Pure binary ICO encoder (`ICONDIR` + `ICONDIRENTRY[]` wrapping PNG frames),
 * `site.webmanifest` builder, and HTML `<head>` link snippet generator.
 * No React, no DOM/Canvas APIs, never throws on user input.
 */

export interface FaviconIconSpec {
  fileName: string;
  size: number;
  purposeLabel: string;
}

export const FAVICON_PNG_SPECS: readonly FaviconIconSpec[] = [
  { fileName: 'favicon-16x16.png', size: 16, purposeLabel: 'Browser tab (16×16)' },
  { fileName: 'favicon-32x32.png', size: 32, purposeLabel: 'Retina tab / taskbar (32×32)' },
  { fileName: 'apple-touch-icon.png', size: 180, purposeLabel: 'iOS Home Screen (180×180)' },
  { fileName: 'android-chrome-192x192.png', size: 192, purposeLabel: 'Android / PWA (192×192)' },
  { fileName: 'android-chrome-512x512.png', size: 512, purposeLabel: 'PWA Splash (512×512)' },
];

export interface FaviconGeneratorOptions {
  appName: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
  transparentBackground: boolean;
  paddingPercent: number;
  borderRadiusPercent: number;
}

export const DEFAULT_FAVICON_OPTIONS: FaviconGeneratorOptions = {
  appName: 'My Web App',
  shortName: 'App',
  themeColor: '#6366f1',
  backgroundColor: '#ffffff',
  transparentBackground: true,
  paddingPercent: 8,
  borderRadiusPercent: 0,
};

export interface IcoFrameInput {
  width: number;
  height: number;
  pngBytes: Uint8Array;
}

export interface IcoEncodeResult {
  bytes: Uint8Array<ArrayBuffer> | null;
  error: string | null;
}

function hasPngSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

/**
 * Packs one or more PNG-encoded icon frames (e.g. 16×16 and 32×32) into a standard
 * binary `.ico` file (`ICONDIR` 6-byte header + `16 * count` directory entries + PNG data).
 */
export function encodePngFramesToIco(frames: readonly IcoFrameInput[]): IcoEncodeResult {
  if (frames.length === 0) {
    return { bytes: null, error: 'At least one PNG frame is required to build favicon.ico.' };
  }

  for (const frame of frames) {
    if (frame.width <= 0 || frame.width > 256 || frame.height <= 0 || frame.height > 256) {
      return {
        bytes: null,
        error: `ICO frame dimensions must be between 1 and 256 px (got ${frame.width}×${frame.height}).`,
      };
    }
    if (!hasPngSignature(frame.pngBytes)) {
      return {
        bytes: null,
        error: `ICO frame (${frame.width}×${frame.height}) is missing a valid PNG header.`,
      };
    }
  }

  const headerBytes = 6;
  const dirBytes = 16 * frames.length;
  let payloadBytes = 0;
  for (const frame of frames) {
    payloadBytes += frame.pngBytes.length;
  }

  const totalLength = headerBytes + dirBytes + payloadBytes;
  const buffer = new ArrayBuffer(totalLength);
  const out = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // ICONDIR (6 bytes)
  view.setUint16(0, 0, true); // Reserved = 0
  view.setUint16(2, 1, true); // Type 1 = ICO
  view.setUint16(4, frames.length, true); // Image count

  let currentDataOffset = headerBytes + dirBytes;

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (!frame) continue;
    const entryOffset = headerBytes + i * 16;

    // 256 px is stored as 0 in ICONDIRENTRY
    out[entryOffset] = frame.width === 256 ? 0 : frame.width;
    out[entryOffset + 1] = frame.height === 256 ? 0 : frame.height;
    out[entryOffset + 2] = 0; // Palette count (0 = truecolor)
    out[entryOffset + 3] = 0; // Reserved = 0
    view.setUint16(entryOffset + 4, 1, true); // Color planes = 1
    view.setUint16(entryOffset + 6, 32, true); // 32 bpp RGBA
    view.setUint32(entryOffset + 8, frame.pngBytes.length, true);
    view.setUint32(entryOffset + 12, currentDataOffset, true);

    out.set(frame.pngBytes, currentDataOffset);
    currentDataOffset += frame.pngBytes.length;
  }

  return { bytes: out, error: null };
}

export function buildSiteWebmanifest(options: FaviconGeneratorOptions): string {
  const manifest = {
    name: options.appName.trim() || 'My Web App',
    short_name: options.shortName.trim() || 'App',
    icons: [
      {
        src: '/android-chrome-192x192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/android-chrome-512x512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
    theme_color: options.themeColor || '#6366f1',
    background_color: options.backgroundColor || '#ffffff',
    display: 'standalone',
  };
  return JSON.stringify(manifest, null, 2);
}

export function buildFaviconHtmlLinks(themeColor: string): string {
  const safeTheme = themeColor.trim() || '#6366f1';
  return [
    '<link rel="icon" href="/favicon.ico" sizes="32x32" />',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/site.webmanifest" />',
    `<meta name="theme-color" content="${safeTheme}" />`,
  ].join('\n');
}
