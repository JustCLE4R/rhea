export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: unknown;
  /** Raw Base64URL signature segment. */
  signature: string;
  /** `<header>.<payload>`, i.e. the bytes that were signed. */
  signingInput: string;
}

export interface DecodeResult {
  decoded: DecodedJwt | null;
  error: string | null;
}

export type SecretEncoding = 'utf8' | 'base64';

export interface VerifyResult {
  valid: boolean;
  error: string | null;
}

export interface TimeClaim {
  name: 'exp' | 'nbf' | 'iat';
  label: string;
  seconds: number;
  date: Date;
  relative: string;
}

export type TokenStatus = 'valid' | 'expired' | 'not-yet-valid' | 'no-expiry';

/** jwt.io's well-known example, signed with the HS256 secret `your-256-bit-secret`. */
export const SAMPLE_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
export const SAMPLE_SECRET = 'your-256-bit-secret';

const HMAC_HASHES: Record<string, string> = {
  HS256: 'SHA-256',
  HS384: 'SHA-384',
  HS512: 'SHA-512',
};

const encoder = new TextEncoder();

/** Decodes standard or URL-safe Base64 (padding optional) into bytes. Throws on invalid input. */
export function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const compact = input.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(compact) || compact.replace(/=+$/, '').length % 4 === 1) {
    throw new Error('not valid Base64URL');
  }
  const standard = compact.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(standard + '='.repeat((4 - (standard.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJsonSegment(segment: string, name: string): unknown {
  let bytes: Uint8Array;
  try {
    bytes = base64UrlToBytes(segment);
  } catch {
    throw new Error(`The ${name} is not valid Base64URL.`);
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`The ${name} is not valid UTF-8.`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`The ${name} is not valid JSON.`);
  }
}

/** Decodes a JWS-compact JWT (`header.payload.signature`). Accepts an optional `Bearer ` prefix. Never throws. */
export function decodeJwt(input: string): DecodeResult {
  const token = input.trim().replace(/^Bearer\s+/i, '');
  if (token === '') return { decoded: null, error: null };

  const parts = token.split('.');
  if (parts.length === 5) {
    return { decoded: null, error: 'This is an encrypted JWT (JWE, 5 parts). It cannot be decoded without the decryption key.' };
  }
  if (parts.length !== 3) {
    return { decoded: null, error: `A JWT has 3 dot-separated parts (header.payload.signature); found ${parts.length}.` };
  }
  const [headerPart = '', payloadPart = '', signature = ''] = parts;
  try {
    const header = decodeJsonSegment(headerPart, 'header');
    if (header === null || typeof header !== 'object' || Array.isArray(header)) {
      return { decoded: null, error: 'The header must be a JSON object.' };
    }
    const payload = decodeJsonSegment(payloadPart, 'payload');
    return {
      decoded: { header: header as Record<string, unknown>, payload, signature, signingInput: `${headerPart}.${payloadPart}` },
      error: null,
    };
  } catch (error) {
    return { decoded: null, error: error instanceof Error ? error.message : String(error) };
  }
}

const relativeFormatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** Human relative time, e.g. "in 3 days" or "5 minutes ago". */
export function formatRelative(targetMs: number, nowMs: number): string {
  const diffSeconds = Math.round((targetMs - nowMs) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
    ['second', 1],
  ];
  for (const [unit, seconds] of units) {
    if (Math.abs(diffSeconds) >= seconds || unit === 'second') {
      return relativeFormatter.format(Math.round(diffSeconds / seconds), unit);
    }
  }
  return relativeFormatter.format(0, 'second');
}

const CLAIM_LABELS: Record<TimeClaim['name'], string> = {
  exp: 'Expires',
  nbf: 'Not before',
  iat: 'Issued at',
};

/** Extracts numeric `exp`, `nbf`, `iat` claims (NumericDate, seconds since epoch). */
export function getTimeClaims(payload: unknown, now: Date = new Date()): TimeClaim[] {
  if (payload === null || typeof payload !== 'object') return [];
  const record = payload as Record<string, unknown>;
  return (['exp', 'nbf', 'iat'] as const).flatMap((name) => {
    const value = record[name];
    if (typeof value !== 'number' || !Number.isFinite(value)) return [];
    const date = new Date(value * 1000);
    return [{ name, label: CLAIM_LABELS[name], seconds: value, date, relative: formatRelative(date.getTime(), now.getTime()) }];
  });
}

export function getTokenStatus(payload: unknown, now: Date = new Date()): TokenStatus {
  const claims = getTimeClaims(payload, now);
  const exp = claims.find((claim) => claim.name === 'exp');
  const nbf = claims.find((claim) => claim.name === 'nbf');
  if (exp && exp.date.getTime() <= now.getTime()) return 'expired';
  if (nbf && nbf.date.getTime() > now.getTime()) return 'not-yet-valid';
  return exp ? 'valid' : 'no-expiry';
}

export function getAlgorithm(header: Record<string, unknown>): string {
  return typeof header.alg === 'string' ? header.alg : 'unknown';
}

export function isHmacAlgorithm(alg: string): boolean {
  return alg in HMAC_HASHES;
}

function secretToBytes(secret: string, encoding: SecretEncoding): Uint8Array<ArrayBuffer> {
  return encoding === 'base64' ? base64UrlToBytes(secret) : encoder.encode(secret);
}

/** Verifies an HS256/HS384/HS512 signature locally with Web Crypto. Never throws. */
export async function verifyHmacSignature(
  input: string,
  secret: string,
  encoding: SecretEncoding = 'utf8',
): Promise<VerifyResult> {
  const { decoded, error } = decodeJwt(input);
  if (!decoded) return { valid: false, error: error ?? 'Enter a token first.' };
  const alg = getAlgorithm(decoded.header);
  const hash = HMAC_HASHES[alg];
  if (!hash) {
    return {
      valid: false,
      error:
        alg === 'none'
          ? 'This token is unsigned (alg "none"). Never accept such tokens.'
          : `Only HS256, HS384 and HS512 can be verified locally. This token uses ${alg}.`,
    };
  }
  if (secret === '') return { valid: false, error: 'Enter the secret to verify the signature.' };
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return { valid: false, error: 'Web Crypto is unavailable (it requires HTTPS or localhost).' };
  }
  let keyBytes: Uint8Array<ArrayBuffer>;
  let signatureBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = secretToBytes(secret, encoding);
  } catch {
    return { valid: false, error: 'The secret is not valid Base64.' };
  }
  try {
    signatureBytes = base64UrlToBytes(decoded.signature);
  } catch {
    return { valid: false, error: 'The signature is not valid Base64URL.' };
  }
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: { name: hash } }, false, ['verify']);
  const valid = await crypto.subtle.verify('HMAC', key, signatureBytes, encoder.encode(decoded.signingInput));
  return { valid, error: null };
}

/** Pretty JSON for display. */
export function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
