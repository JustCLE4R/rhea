import { describe, expect, it } from 'vitest';
import {
  SAMPLE_CERTIFICATE_PEM,
  computeCertificateFingerprintSha256,
  formatCertificateAsJson,
  parseX509Pem,
} from './logic';

describe('x509-cert-parser logic', () => {
  it('parses Subject, Issuer, SANs, ECDSA P-256 key, and exact SHA-256 fingerprint', async () => {
    const res = parseX509Pem(SAMPLE_CERTIFICATE_PEM, new Date('2026-06-01T00:00:00Z'));
    expect(res.error).toBeNull();
    expect(res.cert).not.toBeNull();
    if (!res.cert) return;

    expect(res.cert.version).toBe('v3');
    expect(res.cert.serialNumberHex).toBe('04:A1:B2:C3:D4:E5');
    expect(res.cert.subjectFields).toEqual({
      C: 'US',
      O: 'Utilix Lab', // encoded in the fixture certificate (predates the Rhea rename)
      CN: 'tools.yudistira.dev',
    });
    expect(res.cert.selfIssued).toBe(true);
    expect(res.cert.isCa).toBe(true);
    expect(res.cert.publicKeyAlgorithm).toBe('ECDSA (P-256 (prime256v1))');
    expect(res.cert.publicKeySizeLabel).toBe('256-bit');
    expect(res.cert.signatureAlgorithm).toBe('ECDSA with SHA-256');
    expect(res.cert.validityStatus).toBe('valid');
    expect(res.cert.daysRemaining).toBeGreaterThan(3000);

    expect(res.cert.subjectAltNames).toEqual([
      { type: 'DNS', value: 'tools.yudistira.dev' },
      { type: 'DNS', value: '*.tools.yudistira.dev' },
      { type: 'IP', value: '127.0.0.1' },
      { type: 'URI', value: 'https://tools.yudistira.dev' },
      { type: 'Email', value: 'admin@yudistira.dev' },
    ]);

    const fp = await computeCertificateFingerprintSha256(res.cert.derBytes);
    expect(fp).toBe(
      'B1:CD:63:86:A7:D8:EB:8D:EF:E8:A6:83:26:74:34:61:EE:A4:11:74:CD:4C:35:10:08:E8:38:CB:0F:45:18:BD',
    );

    const json = JSON.parse(formatCertificateAsJson(res.cert, fp)) as { fingerprintSha256: string };
    expect(json.fingerprintSha256).toBe(fp);
  });

  it('evaluates expired and not-yet-valid certificates deterministically via injected `now`', () => {
    const beforeValid = parseX509Pem(SAMPLE_CERTIFICATE_PEM, new Date('2024-01-01T00:00:00Z'));
    expect(beforeValid.cert?.validityStatus).toBe('not-yet-valid');
    expect(beforeValid.cert?.validityLabel).toMatch(/Not yet valid/);

    const expired = parseX509Pem(SAMPLE_CERTIFICATE_PEM, new Date('2036-01-15T00:00:00Z'));
    expect(expired.cert?.validityStatus).toBe('expired');
    expect(expired.cert?.validityLabel).toMatch(/Expired/);
  });

  it('returns empty output on blank input and rejects private keys, CSRs, and corrupted DER', () => {
    expect(parseX509Pem('   ')).toEqual({ cert: null, error: null });
    expect(
      parseX509Pem('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----').error,
    ).toMatch(/private key/);
    expect(
      parseX509Pem('-----BEGIN CERTIFICATE REQUEST-----\nAAAA\n-----END CERTIFICATE REQUEST-----')
        .error,
    ).toMatch(/Certificate Signing Request/);
    expect(
      parseX509Pem('-----BEGIN CERTIFICATE-----\nYWJjZA==\n-----END CERTIFICATE-----').error,
    ).toMatch(/Invalid ASN\.1 DER/);
  });
});
