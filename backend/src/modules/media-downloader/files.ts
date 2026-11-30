/**
 * Filename, MIME and Content-Disposition helpers. Source-provided names (titles) are never used
 * on disk; they only become the *download* name, after sanitising.
 */

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  flv: 'video/x-flv',
  '3gp': 'video/3gpp',
  ts: 'video/mp2t',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  aac: 'audio/aac',
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  weba: 'audio/webm',
  vtt: 'text/vtt',
  srt: 'application/x-subrip',
};

export function mimeTypeForExtension(extension: string): string {
  return MIME_BY_EXTENSION[extension.toLowerCase()] ?? 'application/octet-stream';
}

/** Extensions the worker accepts as final output (anything else is treated as a failure). */
export function isKnownMediaExtension(extension: string): boolean {
  return extension.toLowerCase() in MIME_BY_EXTENSION;
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/**
 * Turns an untrusted title into a safe file base name: no path separators, control or
 * reserved characters, no leading dots, bounded length (in UTF-8 bytes), never empty.
 */
export function sanitizeFileBaseName(raw: string | null | undefined, fallback = 'download'): string {
  let name = (raw ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '') // control + format chars (incl. bidi overrides)
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+/, '')
    .replace(/[.\s]+$/, '');

  // Bound to 150 UTF-8 bytes without splitting a code point.
  const encoder = new TextEncoder();
  if (encoder.encode(name).length > 150) {
    let out = '';
    for (const char of name) {
      if (encoder.encode(out + char).length > 150) break;
      out += char;
    }
    name = out.trim();
  }
  if (name === '' || WINDOWS_RESERVED.test(name)) return fallback;
  return name;
}

export function buildDownloadFileName(title: string | null, extension: string): string {
  const ext = extension.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
  return `${sanitizeFileBaseName(title)}.${ext}`;
}

/** RFC 6266 `attachment` header with an ASCII fallback plus an RFC 5987 UTF-8 `filename*`. */
export function contentDisposition(fileName: string): string {
  const ascii = fileName
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/["\\%;]/g, '_')
    .trim();
  const fallback = ascii.replace(/^\.+/, '') || 'download';
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/** Parses a single `Range: bytes=…` header. Returns null when absent/unsatisfiable-as-range, 'invalid' when malformed. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'invalid' | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return 'invalid'; // multi-range or garbage
  const [, startRaw = '', endRaw = ''] = match;
  if (startRaw === '' && endRaw === '') return 'invalid';
  let start: number;
  let end: number;
  if (startRaw === '') {
    const suffix = Number(endRaw);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(startRaw);
    end = endRaw === '' ? size - 1 : Math.min(Number(endRaw), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return 'invalid';
  return { start, end };
}
