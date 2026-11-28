export type HashAlgorithm = 'MD5' | 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512' | 'CRC32';
export type OutputEncoding = 'hex' | 'base64';

export const ALGORITHMS: readonly HashAlgorithm[] = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512', 'CRC32'];

/** Algorithms considered broken for security purposes (fine for checksums). */
export const WEAK_ALGORITHMS: ReadonlySet<HashAlgorithm> = new Set(['MD5', 'SHA-1', 'CRC32']);

export interface HashOutput {
  algorithm: HashAlgorithm;
  bytes: Uint8Array | null;
  error: string | null;
}

const encoder = new TextEncoder();

export function textToBytes(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text);
}

// ---------------------------------------------------------------------------
// MD5 (RFC 1321), implemented here because Web Crypto does not offer it
// ---------------------------------------------------------------------------

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x1_0000_0000) >>> 0);

export function md5(data: Uint8Array): Uint8Array {
  const length = data.length;
  const paddedLength = (((length + 8) >>> 6) + 1) << 6;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(data);
  buffer[length] = 0x80;
  const view = new DataView(buffer.buffer);
  const bitLength = length * 8;
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x1_0000_0000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const words = new Array<number>(16);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) words[i] = view.getUint32(offset + i * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = (f + a + (MD5_K[i] ?? 0) + (words[g] ?? 0)) | 0;
      const shift = MD5_SHIFTS[i] ?? 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((word, i) => outView.setUint32(i * 4, word >>> 0, true));
  return out;
}

/** HMAC (RFC 2104) over MD5, block size 64 bytes. */
export function hmacMd5(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockKey = new Uint8Array(64);
  blockKey.set(key.length > 64 ? md5(key) : key);
  const inner = new Uint8Array(64 + message.length);
  const outer = new Uint8Array(64 + 16);
  for (let i = 0; i < 64; i += 1) {
    inner[i] = (blockKey[i] ?? 0) ^ 0x36;
    outer[i] = (blockKey[i] ?? 0) ^ 0x5c;
  }
  inner.set(message, 64);
  outer.set(md5(inner), 64);
  return md5(outer);
}

// ---------------------------------------------------------------------------
// CRC32 (IEEE 802.3, as used by zip/gzip/PNG)
// ---------------------------------------------------------------------------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): Uint8Array {
  let crc = 0xffffffff;
  for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  const value = (crc ^ 0xffffffff) >>> 0;
  return new Uint8Array([value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function subtle(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto is unavailable (it requires HTTPS or localhost).');
  }
  return crypto.subtle;
}

/** Computes one digest, or an HMAC when `hmacKey` is given. CRC32 has no HMAC form. */
export async function computeHash(
  algorithm: HashAlgorithm,
  data: Uint8Array<ArrayBuffer>,
  hmacKey?: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array> {
  if (algorithm === 'CRC32') {
    if (hmacKey) throw new Error('CRC32 is a checksum and has no HMAC variant.');
    return crc32(data);
  }
  if (algorithm === 'MD5') return hmacKey ? hmacMd5(hmacKey, data) : md5(data);
  if (hmacKey) {
    const key = await subtle().importKey('raw', hmacKey, { name: 'HMAC', hash: algorithm }, false, ['sign']);
    return new Uint8Array(await subtle().sign('HMAC', key, data));
  }
  return new Uint8Array(await subtle().digest(algorithm, data));
}

/** Computes every algorithm; individual failures are reported per row. Never throws. */
export async function computeAll(
  data: Uint8Array<ArrayBuffer>,
  hmacKey?: Uint8Array<ArrayBuffer>,
  algorithms: readonly HashAlgorithm[] = ALGORITHMS,
): Promise<HashOutput[]> {
  return Promise.all(
    algorithms.map(async (algorithm) => {
      try {
        return { algorithm, bytes: await computeHash(algorithm, data, hmacKey), error: null };
      } catch (error) {
        return { algorithm, bytes: null, error: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
}

export function toHex(bytes: Uint8Array, uppercase = false): string {
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return uppercase ? hex.toUpperCase() : hex;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function formatDigest(bytes: Uint8Array, encoding: OutputEncoding, uppercase = false): string {
  return encoding === 'hex' ? toHex(bytes, uppercase) : toBase64(bytes);
}

/** Case/whitespace-insensitive comparison of a digest against an expected hex or Base64 value. */
export function matchesExpected(bytes: Uint8Array, expected: string): boolean {
  const value = expected.trim();
  if (!value) return false;
  return value.replace(/\s+/g, '').toLowerCase() === toHex(bytes) || value === toBase64(bytes);
}
