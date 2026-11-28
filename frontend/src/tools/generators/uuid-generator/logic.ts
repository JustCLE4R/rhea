export type IdFormat = 'uuid-v4' | 'uuid-v7' | 'ulid' | 'nanoid';

export const MIN_ID_COUNT = 1;
export const MAX_ID_COUNT = 100;
export const DEFAULT_NANOID_ALPHABET =
  '_-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const DEFAULT_NANOID_LENGTH = 21;

export interface IdGeneratorOptions {
  format: IdFormat;
  count: number;
  uppercase: boolean;
  hyphens: boolean;
  nanoidLength: number;
  nanoidAlphabet: string;
}

export const DEFAULT_ID_OPTIONS: IdGeneratorOptions = {
  format: 'uuid-v4',
  count: 10,
  uppercase: false,
  hyphens: true,
  nanoidLength: DEFAULT_NANOID_LENGTH,
  nanoidAlphabet: DEFAULT_NANOID_ALPHABET,
};

/** Fills a byte array with cryptographically random bytes. Injectable for tests. */
export type ByteRandomSource = (bytes: Uint8Array<ArrayBuffer>) => void;

export const cryptoByteSource: ByteRandomSource = (bytes) => {
  crypto.getRandomValues(bytes);
};

const HEX_TABLE = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function bytesToUuid(bytes: Uint8Array, hyphens: boolean, uppercase: boolean): string {
  const h = (idx: number) => HEX_TABLE[bytes[idx] ?? 0] ?? '00';
  const raw = hyphens
    ? `${h(0)}${h(1)}${h(2)}${h(3)}-${h(4)}${h(5)}-${h(6)}${h(7)}-${h(8)}${h(9)}-${h(10)}${h(11)}${h(12)}${h(13)}${h(14)}${h(15)}`
    : `${h(0)}${h(1)}${h(2)}${h(3)}${h(4)}${h(5)}${h(6)}${h(7)}${h(8)}${h(9)}${h(10)}${h(11)}${h(12)}${h(13)}${h(14)}${h(15)}`;
  return uppercase ? raw.toUpperCase() : raw;
}

function write48BitMs(bytes: Uint8Array, ms: number) {
  const high = Math.floor(ms / 0x1_0000_0000);
  const low = ms >>> 0;
  bytes[0] = (high >>> 8) & 0xff;
  bytes[1] = high & 0xff;
  bytes[2] = (low >>> 24) & 0xff;
  bytes[3] = (low >>> 16) & 0xff;
  bytes[4] = (low >>> 8) & 0xff;
  bytes[5] = low & 0xff;
}

/** Generates a single RFC 9562 UUID v4. */
export function generateUuidV4(
  options: { uppercase?: boolean; hyphens?: boolean } = {},
  source: ByteRandomSource = cryptoByteSource,
): string {
  const bytes = new Uint8Array(16);
  source(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40; // version 4
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // variant 10xx
  return bytesToUuid(bytes, options.hyphens ?? true, options.uppercase ?? false);
}

/**
 * Encodes 48-bit ms timestamp (10 chars) + 10 random bytes (16 chars) as a 26-char Crockford Base32 ULID.
 */
function encodeUlid(ms: number, rand10: Uint8Array, lowercase: boolean): string {
  let time = Math.floor(ms);
  const timeChars = new Array<string>(10);
  for (let i = 9; i >= 0; i -= 1) {
    timeChars[i] = CROCKFORD[time % 32] ?? '0';
    time = Math.floor(time / 32);
  }

  // 80 bits (10 bytes) -> 16 Base32 characters (5 bits each)
  const r = (idx: number) => rand10[idx] ?? 0;
  const randChars = [
    CROCKFORD[(r(0) >>> 3) & 31],
    CROCKFORD[((r(0) << 2) | (r(1) >>> 6)) & 31],
    CROCKFORD[(r(1) >>> 1) & 31],
    CROCKFORD[((r(1) << 4) | (r(2) >>> 4)) & 31],
    CROCKFORD[((r(2) << 1) | (r(3) >>> 7)) & 31],
    CROCKFORD[(r(3) >>> 2) & 31],
    CROCKFORD[((r(3) << 3) | (r(4) >>> 5)) & 31],
    CROCKFORD[r(4) & 31],
    CROCKFORD[(r(5) >>> 3) & 31],
    CROCKFORD[((r(5) << 2) | (r(6) >>> 6)) & 31],
    CROCKFORD[(r(6) >>> 1) & 31],
    CROCKFORD[((r(6) << 4) | (r(7) >>> 4)) & 31],
    CROCKFORD[((r(7) << 1) | (r(8) >>> 7)) & 31],
    CROCKFORD[(r(8) >>> 2) & 31],
    CROCKFORD[((r(8) << 3) | (r(9) >>> 5)) & 31],
    CROCKFORD[r(9) & 31],
  ].join('');

  const ulid = `${timeChars.join('')}${randChars}`;
  return lowercase ? ulid.toLowerCase() : ulid;
}

function incrementBytes(bytes: Uint8Array): boolean {
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    const next = (bytes[i] ?? 0) + 1;
    if (next <= 0xff) {
      bytes[i] = next;
      return true;
    }
    bytes[i] = 0;
  }
  return false; // overflow
}

/** Generates an unbiased NanoID using bitmask rejection sampling. */
export function generateNanoId(
  length: number = DEFAULT_NANOID_LENGTH,
  alphabet: string = DEFAULT_NANOID_ALPHABET,
  source: ByteRandomSource = cryptoByteSource,
): string {
  const uniqueChars = [...new Set([...alphabet])];
  const mask = (2 << Math.floor(Math.log2(uniqueChars.length - 1))) - 1;
  const step = Math.ceil((1.6 * mask * length) / uniqueChars.length);
  const out: string[] = [];
  while (out.length < length) {
    const bytes = new Uint8Array(step);
    source(bytes);
    for (const byte of bytes) {
      const idx = byte & mask;
      const ch = uniqueChars[idx];
      if (ch !== undefined) {
        out.push(ch);
        if (out.length === length) break;
      }
    }
  }
  return out.join('');
}

export interface GenerateIdsResult {
  ids: string[];
  error: string | null;
}

/**
 * Generates a batch of IDs. UUID v7 and ULID batches are strictly monotonic
 * even when generated within the same millisecond (`nowMs`). Never throws.
 */
export function generateIds(
  options: IdGeneratorOptions = DEFAULT_ID_OPTIONS,
  source: ByteRandomSource = cryptoByteSource,
  nowMs: number = Date.now(),
): GenerateIdsResult {
  if (!Number.isInteger(options.count) || options.count < MIN_ID_COUNT || options.count > MAX_ID_COUNT) {
    return {
      ids: [],
      error: `Count must be a whole number between ${MIN_ID_COUNT} and ${MAX_ID_COUNT}.`,
    };
  }

  if (options.format === 'nanoid') {
    if (!Number.isInteger(options.nanoidLength) || options.nanoidLength < 4 || options.nanoidLength > 128) {
      return { ids: [], error: 'NanoID length must be between 4 and 128.' };
    }
    const unique = [...new Set([...options.nanoidAlphabet])];
    if (unique.length < 2 || unique.length > 256) {
      return {
        ids: [],
        error: 'NanoID alphabet must contain between 2 and 256 unique characters.',
      };
    }
    return {
      ids: Array.from({ length: options.count }, () =>
        generateNanoId(options.nanoidLength, options.nanoidAlphabet, source),
      ),
      error: null,
    };
  }

  if (options.format === 'uuid-v4') {
    return {
      ids: Array.from({ length: options.count }, () =>
        generateUuidV4({ uppercase: options.uppercase, hyphens: options.hyphens }, source),
      ),
      error: null,
    };
  }

  if (options.format === 'uuid-v7') {
    const ids: string[] = [];
    let currentMs = Math.max(0, Math.floor(nowMs));
    const seedBuf = new Uint8Array(2);
    source(seedBuf);
    // Start 12-bit monotonic counter in the lower half [0, 2047] so 100+ IDs fit without overflow.
    let seq12 = (((seedBuf[0] ?? 0) << 8) | (seedBuf[1] ?? 0)) & 0x07ff;

    for (let i = 0; i < options.count; i += 1) {
      if (i > 0) {
        seq12 += 1;
        if (seq12 > 0x0fff) {
          currentMs += 1;
          seq12 = 0;
        }
      }
      const bytes = new Uint8Array(16);
      source(bytes);
      write48BitMs(bytes, currentMs);
      bytes[6] = 0x70 | ((seq12 >>> 8) & 0x0f); // version 7 + high 4 bits of rand_a
      bytes[7] = seq12 & 0xff; // low 8 bits of rand_a
      bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // variant 10xx
      ids.push(bytesToUuid(bytes, options.hyphens, options.uppercase));
    }
    return { ids, error: null };
  }

  // ULID (monotonic within the same millisecond)
  const ids: string[] = [];
  let currentMs = Math.max(0, Math.floor(nowMs));
  const rand10 = new Uint8Array(10);
  source(rand10);
  // Clear top bit on initial seed so incrementing 100 times cannot overflow 80 bits.
  rand10[0] = (rand10[0] ?? 0) & 0x7f;

  for (let i = 0; i < options.count; i += 1) {
    if (i > 0 && !incrementBytes(rand10)) {
      currentMs += 1;
      source(rand10);
    }
    ids.push(encodeUlid(currentMs, rand10, !options.uppercase));
  }
  return { ids, error: null };
}

export interface InspectedIdentifier {
  valid: boolean;
  kind: 'uuid' | 'ulid' | null;
  canonical: string | null;
  version: string | null;
  variant: string | null;
  timestampMs: number | null;
  timestampIso: string | null;
  error: string | null;
}

const CROCKFORD_DECODE: Record<string, number> = {};
for (let i = 0; i < CROCKFORD.length; i += 1) {
  const ch = CROCKFORD[i];
  if (ch) CROCKFORD_DECODE[ch] = i;
}

/** Parses and validates a UUID (v1–v8, nil, max) or 26-character ULID. Never throws. */
export function inspectIdentifier(rawInput: string): InspectedIdentifier {
  const trimmed = rawInput.trim();
  if (trimmed === '') {
    return {
      valid: false,
      kind: null,
      canonical: null,
      version: null,
      variant: null,
      timestampMs: null,
      timestampIso: null,
      error: null,
    };
  }

  // Check UUID (with or without hyphens, optional urn:uuid: prefix)
  const withoutUrn = trimmed.replace(/^urn:uuid:/i, '');
  const uuidHex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
    withoutUrn,
  )
    ? withoutUrn.replace(/-/g, '').toLowerCase()
    : /^[0-9a-fA-F]{32}$/.test(withoutUrn)
      ? withoutUrn.toLowerCase()
      : null;

  if (uuidHex !== null) {
    const canonical = `${uuidHex.slice(0, 8)}-${uuidHex.slice(8, 12)}-${uuidHex.slice(12, 16)}-${uuidHex.slice(16, 20)}-${uuidHex.slice(20)}`;
    if (/^0{32}$/.test(uuidHex)) {
      return {
        valid: true,
        kind: 'uuid',
        canonical,
        version: 'Nil UUID (all zeros)',
        variant: 'Nil',
        timestampMs: null,
        timestampIso: null,
        error: null,
      };
    }
    if (/^f{32}$/.test(uuidHex)) {
      return {
        valid: true,
        kind: 'uuid',
        canonical,
        version: 'Max UUID (all ones)',
        variant: 'Max',
        timestampMs: null,
        timestampIso: null,
        error: null,
      };
    }

    const versionNibble = Number.parseInt(uuidHex[12] ?? '0', 16);
    const variantNibble = Number.parseInt(uuidHex[16] ?? '0', 16);

    const variant =
      (variantNibble & 0x8) === 0
        ? 'NCS backward compatible (0xxx)'
        : (variantNibble & 0xc) === 0x8
          ? 'RFC 9562 / 4122 (10xx)'
          : (variantNibble & 0xe) === 0xc
            ? 'Microsoft GUID (110x)'
            : 'Reserved future (111x)';

    let timestampMs: number | null = null;
    if (versionNibble === 7) {
      timestampMs = Number(BigInt(`0x${uuidHex.slice(0, 12)}`));
    } else if (versionNibble === 1) {
      // 60-bit 100ns intervals since 1582-10-15T00:00:00Z
      const timeLow = BigInt(`0x${uuidHex.slice(0, 8)}`);
      const timeMid = BigInt(`0x${uuidHex.slice(8, 12)}`);
      const timeHi = BigInt(`0x${uuidHex.slice(13, 16)}`);
      const ticks = (timeHi << 48n) | (timeMid << 32n) | timeLow;
      const unixMs = (ticks - 122192928000000000n) / 10000n;
      timestampMs = Number(unixMs);
    }

    const validDate =
      timestampMs !== null && Number.isFinite(timestampMs) ? new Date(timestampMs) : null;
    const timestampIso =
      validDate && !Number.isNaN(validDate.getTime()) ? validDate.toISOString() : null;

    return {
      valid: true,
      kind: 'uuid',
      canonical,
      version: `Version ${versionNibble}`,
      variant,
      timestampMs: timestampIso ? timestampMs : null,
      timestampIso,
      error: null,
    };
  }

  // Check ULID (26 Crockford Base32 chars; first char <= '7' to fit 48-bit timestamp)
  if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(trimmed)) {
    const upper = trimmed.toUpperCase();
    const firstVal = CROCKFORD_DECODE[upper[0] ?? ''] ?? 8;
    if (firstVal > 7) {
      return {
        valid: false,
        kind: 'ulid',
        canonical: null,
        version: null,
        variant: null,
        timestampMs: null,
        timestampIso: null,
        error: "ULID overflow: the first character must be between '0' and '7' (48-bit timestamp max).",
      };
    }
    let timestampMs = 0;
    for (let i = 0; i < 10; i += 1) {
      timestampMs = timestampMs * 32 + (CROCKFORD_DECODE[upper[i] ?? ''] ?? 0);
    }
    const timestampIso = new Date(timestampMs).toISOString();
    return {
      valid: true,
      kind: 'ulid',
      canonical: upper,
      version: 'ULID (128-bit sortable)',
      variant: 'Crockford Base32',
      timestampMs,
      timestampIso,
      error: null,
    };
  }

  return {
    valid: false,
    kind: null,
    canonical: null,
    version: null,
    variant: null,
    timestampMs: null,
    timestampIso: null,
    error:
      'Not a valid UUID (36 chars with hyphens or 32 hex chars) or ULID (26 Crockford Base32 characters).',
  };
}
