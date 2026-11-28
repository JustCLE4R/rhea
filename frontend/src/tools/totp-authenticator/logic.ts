export type TotpAlgorithm = 'SHA-1' | 'SHA-256';
export type TotpDigits = 6 | 8;

export interface TotpParams {
  secret: string;
  algorithm: TotpAlgorithm;
  digits: TotpDigits;
  period: number;
  issuer?: string;
  account?: string;
}

export const DEFAULT_TOTP_PARAMS: TotpParams = {
  secret: '',
  algorithm: 'SHA-1',
  digits: 6,
  period: 30,
};

/** RFC 6238 test secret ("12345678901234567890" in Base32) — strictly for local testing. */
export const SAMPLE_OTPAUTH_URI =
  'otpauth://totp/Utilix:demo@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Utilix&algorithm=SHA1&digits=6&period=30';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export interface Base32DecodeResult {
  bytes: Uint8Array<ArrayBuffer> | null;
  error: string | null;
}

/** Decodes an RFC 4648 Base32 secret, ignoring spaces, hyphens, and trailing `=` padding. */
export function decodeBase32(raw: string): Base32DecodeResult {
  const cleaned = raw.replace(/[\s-]+/g, '').replace(/=+$/, '').toUpperCase();
  if (cleaned === '') return { bytes: null, error: null };

  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i] ?? '';
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      return {
        bytes: null,
        error: `Invalid Base32 character '${ch}' at position ${i + 1} (expected A–Z or 2–7).`,
      };
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  if (output.length === 0) {
    return { bytes: null, error: 'Base32 secret is too short to produce a key.' };
  }

  const bytes = new Uint8Array(output.length);
  bytes.set(output);
  return { bytes, error: null };
}

/** Parses an `otpauth://totp/...` URI into structured TOTP parameters. Never throws. */
export function parseOtpAuthUri(input: string): { params: TotpParams | null; error: string | null } {
  const trimmed = input.trim();
  if (!trimmed.toLowerCase().startsWith('otpauth://')) {
    return { params: null, error: null };
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { params: null, error: 'Malformed otpauth:// URI.' };
  }

  if (url.host.toLowerCase() !== 'totp') {
    return {
      params: null,
      error: `Unsupported OTP type '${url.host}' (only 'totp' is supported).`,
    };
  }

  const rawLabel = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  const colonIdx = rawLabel.indexOf(':');
  const labelIssuer = colonIdx >= 0 ? rawLabel.slice(0, colonIdx).trim() : undefined;
  const account = colonIdx >= 0 ? rawLabel.slice(colonIdx + 1).trim() : rawLabel || undefined;

  const secret = url.searchParams.get('secret') ?? '';
  if (!secret) {
    return { params: null, error: "otpauth:// URI is missing the required 'secret' query parameter." };
  }

  const rawAlg = (url.searchParams.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '');
  if (rawAlg !== 'SHA1' && rawAlg !== 'SHA256') {
    return {
      params: null,
      error: `Unsupported algorithm '${rawAlg}' (supported: SHA-1, SHA-256).`,
    };
  }
  const algorithm: TotpAlgorithm = rawAlg === 'SHA256' ? 'SHA-256' : 'SHA-1';

  const rawDigits = Number(url.searchParams.get('digits') ?? '6');
  if (rawDigits !== 6 && rawDigits !== 8) {
    return { params: null, error: 'Digits in otpauth:// URI must be 6 or 8.' };
  }

  const rawPeriod = Number(url.searchParams.get('period') ?? '30');
  if (!Number.isInteger(rawPeriod) || rawPeriod < 5 || rawPeriod > 300) {
    return { params: null, error: 'Period in otpauth:// URI must be between 5 and 300 seconds.' };
  }

  const issuer = url.searchParams.get('issuer') ?? labelIssuer;

  return {
    params: {
      secret,
      algorithm,
      digits: rawDigits,
      period: rawPeriod,
      issuer: issuer || undefined,
      account,
    },
    error: null,
  };
}

function counterToBytes(counter: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(8);
  const high = Math.floor(counter / 0x1_0000_0000);
  const low = counter >>> 0;
  buf[0] = (high >>> 24) & 0xff;
  buf[1] = (high >>> 16) & 0xff;
  buf[2] = (high >>> 8) & 0xff;
  buf[3] = high & 0xff;
  buf[4] = (low >>> 24) & 0xff;
  buf[5] = (low >>> 16) & 0xff;
  buf[6] = (low >>> 8) & 0xff;
  buf[7] = low & 0xff;
  return buf;
}

/** Computes a single HOTP/TOTP code for a given 64-bit integer counter via `crypto.subtle`. */
export async function computeHotpForCounter(
  keyBytes: Uint8Array<ArrayBuffer>,
  counter: number,
  algorithm: TotpAlgorithm,
  digits: TotpDigits,
): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterToBytes(counter)));
  const offset = (sig[sig.length - 1] ?? 0) & 0x0f;
  const binary =
    (((sig[offset] ?? 0) & 0x7f) << 24) |
    (((sig[offset + 1] ?? 0) & 0xff) << 16) |
    (((sig[offset + 2] ?? 0) & 0xff) << 8) |
    ((sig[offset + 3] ?? 0) & 0xff);
  const mod = digits === 8 ? 100_000_000 : 1_000_000;
  return String(binary % mod).padStart(digits, '0');
}

export interface TotpEvaluation {
  code: string | null;
  nextCode: string | null;
  counter: number;
  secondsRemaining: number;
  error: string | null;
}

/** Computes the current and next RFC 6238 TOTP codes for `nowMs`. Never throws. */
export async function computeTotp(
  params: TotpParams,
  nowMs: number = Date.now(),
): Promise<TotpEvaluation> {
  const period = Math.max(5, Math.min(300, Math.trunc(params.period)));
  const epochSeconds = Math.floor(nowMs / 1000);
  const counter = Math.floor(epochSeconds / period);
  const secondsRemaining = period - (((epochSeconds % period) + period) % period);

  if (params.secret.trim() === '') {
    return { code: null, nextCode: null, counter, secondsRemaining, error: null };
  }

  const decoded = decodeBase32(params.secret);
  if (decoded.error || !decoded.bytes) {
    return {
      code: null,
      nextCode: null,
      counter,
      secondsRemaining,
      error: decoded.error ?? 'Invalid Base32 secret.',
    };
  }

  try {
    const [code, nextCode] = await Promise.all([
      computeHotpForCounter(decoded.bytes, counter, params.algorithm, params.digits),
      computeHotpForCounter(decoded.bytes, counter + 1, params.algorithm, params.digits),
    ]);
    return { code, nextCode, counter, secondsRemaining, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: null, nextCode: null, counter, secondsRemaining, error: message };
  }
}

export function formatTotpCode(code: string): string {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}
