export type Base64Mode = 'encode' | 'decode';

export interface Base64Options {
  /** Use the URL-safe alphabet (`-` and `_` instead of `+` and `/`). */
  urlSafe: boolean;
  /** Drop trailing `=` padding when encoding. Decoding accepts both forms. */
  omitPadding: boolean;
}

export interface Base64Result {
  output: string;
  error: string | null;
}

export const DEFAULT_BASE64_OPTIONS: Base64Options = {
  urlSafe: false,
  omitPadding: false,
};

const encoder = new TextEncoder();
// Chunk size for String.fromCharCode to stay well below engine argument limits.
const CHUNK_SIZE = 0x8000;

function bytesToBinaryString(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE));
  }
  return binary;
}

/** Encodes arbitrary bytes as Base64. */
export function encodeBytes(bytes: Uint8Array, options: Base64Options = DEFAULT_BASE64_OPTIONS): string {
  let base64 = btoa(bytesToBinaryString(bytes));
  if (options.urlSafe) base64 = base64.replace(/\+/g, '-').replace(/\//g, '_');
  if (options.omitPadding) base64 = base64.replace(/=+$/, '');
  return base64;
}

/**
 * Encodes text as UTF-8 Base64. Unlike a bare `btoa(text)`, this never throws on
 * characters outside Latin-1 (e.g. "日本語" or "🚀").
 */
export function encodeBase64(text: string, options: Base64Options = DEFAULT_BASE64_OPTIONS): string {
  return encodeBytes(encoder.encode(text), options);
}

/**
 * Decodes Base64 (standard or URL-safe, padded or not) into bytes.
 * Whitespace and line breaks (e.g. MIME-wrapped input) are ignored.
 */
export function decodeToBytes(input: string): { bytes: Uint8Array | null; error: string | null } {
  const compact = input.replace(/\s+/g, '');
  if (compact === '') return { bytes: new Uint8Array(0), error: null };

  const invalid = /[^A-Za-z0-9+/\-_=]/.exec(compact);
  if (invalid) {
    return { bytes: null, error: `Invalid character '${invalid[0]}' at position ${invalid.index + 1}.` };
  }

  const firstPad = compact.indexOf('=');
  if (firstPad !== -1 && !/^=+$/.test(compact.slice(firstPad))) {
    return { bytes: null, error: "Padding '=' may only appear at the end of the input." };
  }

  const unpadded = compact.replace(/=+$/, '');
  if (compact.length - unpadded.length > 2) {
    return { bytes: null, error: "Too much padding: at most two '=' characters are allowed." };
  }
  if (unpadded.length % 4 === 1) {
    return { bytes: null, error: 'Invalid length: this is not complete Base64 data.' };
  }
  if (firstPad !== -1 && compact.length % 4 !== 0) {
    return { bytes: null, error: 'Incorrect padding for this input length.' };
  }

  const standard = unpadded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = standard + '='.repeat((4 - (standard.length % 4)) % 4);

  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return { bytes: null, error: 'Malformed Base64 input.' };
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { bytes, error: null };
}

/** Decodes Base64 into UTF-8 text, reporting binary (non-UTF-8) payloads as an error. */
export function decodeBase64(input: string): Base64Result {
  const { bytes, error } = decodeToBytes(input);
  if (!bytes) return { output: '', error };
  try {
    return { output: new TextDecoder('utf-8', { fatal: true }).decode(bytes), error: null };
  } catch {
    return {
      output: '',
      error: 'Decoded data is not valid UTF-8 text (it may be a binary file such as an image).',
    };
  }
}

/** Single entry point used by the UI. Never throws. */
export function convertBase64(
  input: string,
  mode: Base64Mode,
  options: Base64Options = DEFAULT_BASE64_OPTIONS,
): Base64Result {
  if (input === '') return { output: '', error: null };
  return mode === 'encode' ? { output: encodeBase64(input, options), error: null } : decodeBase64(input);
}
