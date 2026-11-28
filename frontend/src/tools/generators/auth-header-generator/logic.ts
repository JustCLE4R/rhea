export type ByteRandomSource = (bytes: Uint8Array<ArrayBuffer>) => void;

export const cryptoByteSource: ByteRandomSource = (bytes) => {
  crypto.getRandomValues(bytes);
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface BasicAuthEncodeResult {
  header: string;
  token: string;
  error: string | null;
}

/**
 * Encodes HTTP Basic Auth credentials per RFC 7617 in UTF-8.
 * Note: RFC 7617 §2 forbids `:` inside the user-id field.
 */
export function encodeBasicAuth(username: string, password: string): BasicAuthEncodeResult {
  if (username === '' && password === '') {
    return { header: '', token: '', error: null };
  }
  if (username.includes(':')) {
    return {
      header: '',
      token: '',
      error: "Username cannot contain ':' in HTTP Basic Auth (RFC 7617 §2).",
    };
  }
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  const token = bytesToBase64(bytes);
  return { header: `Authorization: Basic ${token}`, token, error: null };
}

export interface BasicAuthDecodeResult {
  username: string;
  password: string;
  error: string | null;
}

/** Decodes an `Authorization: Basic ...` header or bare Base64 credential string in UTF-8. */
export function decodeBasicAuth(rawInput: string): BasicAuthDecodeResult {
  const trimmed = rawInput.trim();
  if (trimmed === '') return { username: '', password: '', error: null };

  const withoutHeader = trimmed
    .replace(/^authorization\s*:\s*/i, '')
    .replace(/^basic\s+/i, '')
    .trim();

  if (withoutHeader === '' || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(withoutHeader)) {
    return { username: '', password: '', error: 'Invalid Base64 token in Basic Auth header.' };
  }

  const normalized = withoutHeader.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  if (pad === 1) {
    return { username: '', password: '', error: 'Invalid Base64 length.' };
  }
  const padded = pad === 0 ? normalized : normalized + '='.repeat(4 - pad);

  let rawBytes: Uint8Array;
  try {
    const bin = atob(padded);
    rawBytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  } catch {
    return { username: '', password: '', error: 'Malformed Base64 encoding.' };
  }

  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
  } catch {
    return { username: '', password: '', error: 'Decoded bytes are not valid UTF-8 text.' };
  }

  const colonIdx = decoded.indexOf(':');
  if (colonIdx === -1) {
    return {
      username: '',
      password: '',
      error: "Decoded Basic credential is missing the 'username:password' colon separator.",
    };
  }

  return {
    username: decoded.slice(0, colonIdx),
    password: decoded.slice(colonIdx + 1),
    error: null,
  };
}

export type SecretEncodingFormat = 'alphanumeric' | 'hex' | 'base64url';

export interface ApiKeyOptions {
  prefix: string;
  byteLength: number;
  format: SecretEncodingFormat;
  count: number;
}

export const DEFAULT_API_KEY_OPTIONS: ApiKeyOptions = {
  prefix: 'sk_live_',
  byteLength: 24,
  format: 'base64url',
  count: 5,
};

const ALPHANUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function randomAlphanumeric(length: number, source: ByteRandomSource): string {
  // 62 chars -> mask 63 (unbiased rejection of 62 & 63)
  const out: string[] = [];
  while (out.length < length) {
    const buf = new Uint8Array(length * 2);
    source(buf);
    for (const b of buf) {
      const idx = b & 63;
      const ch = ALPHANUM[idx];
      if (ch !== undefined) {
        out.push(ch);
        if (out.length === length) break;
      }
    }
  }
  return out.join('');
}

export function generateApiKeys(
  options: ApiKeyOptions = DEFAULT_API_KEY_OPTIONS,
  source: ByteRandomSource = cryptoByteSource,
): { keys: string[]; error: string | null } {
  if (!Number.isInteger(options.byteLength) || options.byteLength < 8 || options.byteLength > 64) {
    return { keys: [], error: 'Secret size must be between 8 and 64 bytes.' };
  }
  if (!Number.isInteger(options.count) || options.count < 1 || options.count > 20) {
    return { keys: [], error: 'Count must be between 1 and 20.' };
  }
  if (/\s/.test(options.prefix)) {
    return { keys: [], error: 'Key prefix cannot contain whitespace.' };
  }

  const keys = Array.from({ length: options.count }, () => {
    if (options.format === 'alphanumeric') {
      return `${options.prefix}${randomAlphanumeric(options.byteLength, source)}`;
    }
    const bytes = new Uint8Array(options.byteLength);
    source(bytes);
    const body = options.format === 'hex' ? bytesToHex(bytes) : bytesToBase64Url(bytes);
    return `${options.prefix}${body}`;
  });

  return { keys, error: null };
}

export interface WebhookSignatureResult {
  hexSignature: string;
  headerValue: string;
  base64Signature: string;
  error: string | null;
}

/** Signs a payload string with HMAC-SHA256 via `crypto.subtle`. Never throws. */
export async function computeWebhookHmac(
  secret: string,
  payload: string,
): Promise<WebhookSignatureResult> {
  if (secret === '') {
    return { hexSignature: '', headerValue: '', base64Signature: '', error: null };
  }
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
    const hexSignature = bytesToHex(sig);
    return {
      hexSignature,
      headerValue: `sha256=${hexSignature}`,
      base64Signature: bytesToBase64(sig),
      error: null,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { hexSignature: '', headerValue: '', base64Signature: '', error: msg };
  }
}
