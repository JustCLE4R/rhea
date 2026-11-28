import { describe, expect, it } from 'vitest';
import {
  DEFAULT_API_KEY_OPTIONS,
  computeWebhookHmac,
  decodeBasicAuth,
  encodeBasicAuth,
  generateApiKeys,
  type ByteRandomSource,
} from './logic';

function seqBytes(): ByteRandomSource {
  let c = 1;
  return (bytes) => {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = (c * 37 + i) & 0xff;
      c += 1;
    }
  };
}

describe('auth-header-generator logic', () => {
  it('round-trips UTF-8 Basic Auth credentials including colons in passwords and emoji', () => {
    expect(encodeBasicAuth('', '')).toEqual({ header: '', token: '', error: null });

    const encoded = encodeBasicAuth('ada_lovelace', 'p@ss:w0rd:✨');
    expect(encoded.error).toBeNull();
    expect(encoded.header).toMatch(/^Authorization: Basic /);

    const decoded = decodeBasicAuth(encoded.header);
    expect(decoded).toEqual({
      username: 'ada_lovelace',
      password: 'p@ss:w0rd:✨',
      error: null,
    });
  });

  it('rejects colons inside Basic Auth usernames and malformed Base64 headers', () => {
    expect(encodeBasicAuth('bad:user', 'secret').error).toMatch(/cannot contain ':'/);
    expect(decodeBasicAuth('Authorization: Basic !!!').error).toMatch(/Invalid Base64/);
    // Base64 of "nocolon" -> "bm9jb2xvbg=="
    expect(decodeBasicAuth('bm9jb2xvbg==').error).toMatch(/missing the 'username:password' colon/);
  });

  it('generates prefixed API keys deterministically across formats', () => {
    const base64Keys = generateApiKeys(
      { ...DEFAULT_API_KEY_OPTIONS, prefix: 'sk_live_', byteLength: 16, format: 'base64url', count: 3 },
      seqBytes(),
    );
    expect(base64Keys.error).toBeNull();
    expect(base64Keys.keys).toHaveLength(3);
    for (const k of base64Keys.keys) expect(k.startsWith('sk_live_')).toBe(true);

    const hexKeys = generateApiKeys(
      { prefix: 'whsec_', byteLength: 16, format: 'hex', count: 2 },
      seqBytes(),
    );
    expect(hexKeys.keys[0]).toMatch(/^whsec_[0-9a-f]{32}$/);

    expect(generateApiKeys({ ...DEFAULT_API_KEY_OPTIONS, prefix: 'bad space' }).error).toMatch(
      /whitespace/,
    );
  });

  it('computes RFC 4231 HMAC-SHA256 webhook signatures', async () => {
    // Key = "key", Data = "The quick brown fox jumps over the lazy dog"
    // Known HMAC-SHA256 = f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8
    const res = await computeWebhookHmac('key', 'The quick brown fox jumps over the lazy dog');
    expect(res.error).toBeNull();
    expect(res.hexSignature).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
    expect(res.headerValue).toBe(
      'sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });
});
