import { describe, expect, it } from 'vitest';
import {
  SAMPLE_OTPAUTH_URI,
  computeTotp,
  decodeBase32,
  formatTotpCode,
  parseOtpAuthUri,
} from './logic';

// Official RFC 6238 Appendix B test seeds in Base32:
// ASCII "12345678901234567890" (20 bytes) -> GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
const RFC_SHA1_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
// ASCII "12345678901234567890123456789012" (32 bytes) -> GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA====
const RFC_SHA256_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA====';

describe('RFC 6238 TOTP & Base32 decoding', () => {
  it('matches official RFC 6238 Appendix B SHA-1 and SHA-256 test vectors', async () => {
    // T = 59s -> SHA-1 8-digit = 94287082, SHA-256 8-digit = 46119246
    const sha1At59 = await computeTotp(
      { secret: RFC_SHA1_BASE32, algorithm: 'SHA-1', digits: 8, period: 30 },
      59_000,
    );
    expect(sha1At59.error).toBeNull();
    expect(sha1At59.code).toBe('94287082');
    expect(sha1At59.secondsRemaining).toBe(1);

    const sha256At59 = await computeTotp(
      { secret: RFC_SHA256_BASE32, algorithm: 'SHA-256', digits: 8, period: 30 },
      59_000,
    );
    expect(sha256At59.code).toBe('46119246');

    // T = 1111111109s -> SHA-1 = 07081804, SHA-256 = 68084774
    const sha1At111 = await computeTotp(
      { secret: RFC_SHA1_BASE32, algorithm: 'SHA-1', digits: 8, period: 30 },
      1_111_111_109_000,
    );
    expect(sha1At111.code).toBe('07081804');

    const sha256At111 = await computeTotp(
      { secret: RFC_SHA256_BASE32, algorithm: 'SHA-256', digits: 8, period: 30 },
      1_111_111_109_000,
    );
    expect(sha256At111.code).toBe('68084774');
  });

  it('decodes formatted Base32 strings and rejects invalid characters', () => {
    const clean = decodeBase32('gezd-gnbv gy3t qojq=');
    expect(clean.error).toBeNull();
    expect(new TextDecoder().decode(clean.bytes ?? new Uint8Array())).toBe('1234567890');

    expect(decodeBase32('INVALID0189').error).toMatch(/Invalid Base32 character '0'/);
    expect(decodeBase32('   ')).toEqual({ bytes: null, error: null });
  });

  it('parses otpauth:// URIs and flags malformed URIs', () => {
    const parsed = parseOtpAuthUri(SAMPLE_OTPAUTH_URI);
    expect(parsed.error).toBeNull();
    expect(parsed.params).toMatchObject({
      secret: RFC_SHA1_BASE32,
      issuer: 'Utilix',
      account: 'demo@example.com',
      algorithm: 'SHA-1',
      digits: 6,
      period: 30,
    });

    expect(parseOtpAuthUri('otpauth://hotp/Test?secret=JBSWY3DPEHPK3PXP').error).toMatch(
      /Unsupported OTP type/,
    );
    expect(parseOtpAuthUri('otpauth://totp/Test?issuer=X').error).toMatch(/missing the required 'secret'/);
  });

  it('formats 6- and 8-digit codes cleanly', () => {
    expect(formatTotpCode('287082')).toBe('287 082');
    expect(formatTotpCode('94287082')).toBe('9428 7082');
  });
});
