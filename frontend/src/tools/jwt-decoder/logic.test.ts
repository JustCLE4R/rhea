import { describe, expect, it } from 'vitest';
import {
  SAMPLE_SECRET,
  SAMPLE_TOKEN,
  base64UrlToBytes,
  decodeJwt,
  formatRelative,
  getTimeClaims,
  getTokenStatus,
  verifyHmacSignature,
} from './logic';

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const segment = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)));

async function signToken(header: object, payload: object, secret: string, hash = 'SHA-256'): Promise<string> {
  const input = `${segment(header)}.${segment(payload)}`;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(input)));
  return `${input}.${toBase64Url(signature)}`;
}

describe('decodeJwt', () => {
  it('decodes the sample token', () => {
    const { decoded, error } = decodeJwt(SAMPLE_TOKEN);
    expect(error).toBeNull();
    expect(decoded?.header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(decoded?.payload).toEqual({ sub: '1234567890', name: 'John Doe', iat: 1516239022 });
  });

  it('accepts a Bearer prefix and surrounding whitespace', () => {
    expect(decodeJwt(`  Bearer ${SAMPLE_TOKEN}\n`).decoded).not.toBeNull();
  });

  it('decodes Unicode payloads', () => {
    const token = `${segment({ alg: 'none' })}.${segment({ name: 'José 🚀' })}.`;
    expect(decodeJwt(token).decoded?.payload).toEqual({ name: 'José 🚀' });
  });

  it('returns nothing for empty input', () => {
    expect(decodeJwt('  ')).toEqual({ decoded: null, error: null });
  });

  it.each([
    ['abc', /3 dot-separated parts/],
    ['a.b.c.d.e', /encrypted JWT/],
    ['@@@.e30.sig', /header is not valid Base64URL/],
    [`${segment({ alg: 'HS256' })}.bm90IGpzb24.sig`, /payload is not valid JSON/],
    [`${segment([1, 2])}.${segment({})}.sig`, /header must be a JSON object/],
  ])('rejects malformed token %s', (token, message) => {
    const result = decodeJwt(token);
    expect(result.decoded).toBeNull();
    expect(result.error).toMatch(message);
  });
});

describe('time claims', () => {
  const now = new Date('2026-06-01T12:00:00Z');
  const nowSeconds = now.getTime() / 1000;

  it('extracts exp, nbf, iat as dates with relative labels', () => {
    const claims = getTimeClaims({ iat: nowSeconds - 3600, exp: nowSeconds + 86_400 * 3 }, now);
    expect(claims.map((claim) => claim.name)).toEqual(['exp', 'iat']);
    expect(claims[0]?.relative).toBe('in 3 days');
    expect(claims[1]?.relative).toBe('1 hour ago');
    expect(claims[0]?.date.toISOString()).toBe('2026-06-04T12:00:00.000Z');
  });

  it('ignores non-numeric claims and non-object payloads', () => {
    expect(getTimeClaims({ exp: 'soon' }, now)).toEqual([]);
    expect(getTimeClaims('text', now)).toEqual([]);
  });

  it.each([
    [{ exp: nowSeconds - 1 }, 'expired'],
    [{ exp: nowSeconds + 60 }, 'valid'],
    [{ exp: nowSeconds + 60, nbf: nowSeconds + 30 }, 'not-yet-valid'],
    [{ sub: 'x' }, 'no-expiry'],
  ] as const)('status of %o is %s', (payload, status) => {
    expect(getTokenStatus(payload, now)).toBe(status);
  });

  it('formats relative times', () => {
    expect(formatRelative(0, 0)).toBe('now');
    expect(formatRelative(-120_000, 0)).toBe('2 minutes ago');
    expect(formatRelative(7_200_000, 0)).toBe('in 2 hours');
  });
});

describe('verifyHmacSignature', () => {
  it('verifies the jwt.io sample with its secret', async () => {
    expect(await verifyHmacSignature(SAMPLE_TOKEN, SAMPLE_SECRET)).toEqual({ valid: true, error: null });
  });

  it('rejects a wrong secret', async () => {
    expect(await verifyHmacSignature(SAMPLE_TOKEN, 'wrong')).toEqual({ valid: false, error: null });
  });

  it.each([
    ['HS384', 'SHA-384'],
    ['HS512', 'SHA-512'],
  ])('verifies %s', async (alg, hash) => {
    const token = await signToken({ alg, typ: 'JWT' }, { sub: 'x' }, 's3cret', hash);
    expect((await verifyHmacSignature(token, 's3cret')).valid).toBe(true);
  });

  it('supports Base64-encoded secrets', async () => {
    const token = await signToken({ alg: 'HS256' }, { a: 1 }, 'binary-key');
    const base64Secret = btoa('binary-key');
    expect((await verifyHmacSignature(token, base64Secret, 'base64')).valid).toBe(true);
    expect((await verifyHmacSignature(token, '***', 'base64')).error).toMatch(/not valid Base64/);
  });

  it('detects tampered payloads', async () => {
    const token = await signToken({ alg: 'HS256' }, { role: 'user' }, 'k');
    const [h, , s] = token.split('.');
    const tampered = `${h}.${segment({ role: 'admin' })}.${s}`;
    expect((await verifyHmacSignature(tampered, 'k')).valid).toBe(false);
  });

  it('explains unsupported algorithms and missing input', async () => {
    const rs = `${segment({ alg: 'RS256' })}.${segment({})}.sig`;
    expect((await verifyHmacSignature(rs, 'k')).error).toMatch(/uses RS256/);
    const none = `${segment({ alg: 'none' })}.${segment({})}.`;
    expect((await verifyHmacSignature(none, 'k')).error).toMatch(/unsigned/);
    expect((await verifyHmacSignature(SAMPLE_TOKEN, '')).error).toMatch(/Enter the secret/);
  });
});

describe('base64UrlToBytes', () => {
  it('decodes URL-safe input without padding', () => {
    expect([...base64UrlToBytes('-_8')]).toEqual([0xfb, 0xff]);
  });

  it('throws on invalid characters', () => {
    expect(() => base64UrlToBytes('a b@')).toThrow();
  });
});
