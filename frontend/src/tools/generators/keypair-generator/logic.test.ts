import { describe, expect, it } from 'vitest';
import { arrayBufferToPem, generateKeypairPem } from './logic';

describe('keypair-generator logic', () => {
  it('formats DER bytes into 64-column RFC 7468 PEM blocks', () => {
    const bytes = new Uint8Array(80);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = i;
    }
    const pem = arrayBufferToPem(bytes.buffer, 'PUBLIC KEY');
    const lines = pem.split('\n');
    expect(lines[0]).toBe('-----BEGIN PUBLIC KEY-----');
    expect(lines[lines.length - 1]).toBe('-----END PUBLIC KEY-----');
    expect(lines[1]?.length).toBe(64);
  });

  it('generates real ECDSA P-256 and RSA-OAEP 2048 SPKI & PKCS#8 PEM keypairs via Web Crypto', async () => {
    const ecdsa = await generateKeypairPem('ECDSA-P256');
    expect(ecdsa.error).toBeNull();
    expect(ecdsa.publicKeyPem).toMatch(/^-----BEGIN PUBLIC KEY-----\n[\s\S]+\n-----END PUBLIC KEY-----$/);
    expect(ecdsa.privateKeyPem).toMatch(/^-----BEGIN PRIVATE KEY-----\n[\s\S]+\n-----END PRIVATE KEY-----$/);
    expect(ecdsa.fingerprintSha256.split(':')).toHaveLength(32);

    const rsa = await generateKeypairPem('RSA-OAEP-2048');
    expect(rsa.error).toBeNull();
    expect(rsa.publicKeyPem).toContain('-----BEGIN PUBLIC KEY-----');
    expect(rsa.privateKeyPem).toContain('-----BEGIN PRIVATE KEY-----');
  });

  it('handles Ed25519 generation or graceful NotSupportedError fallback cleanly without throwing', async () => {
    const ed = await generateKeypairPem('Ed25519');
    if (ed.error === null) {
      expect(ed.publicKeyPem).toContain('-----BEGIN PUBLIC KEY-----');
      expect(ed.privateKeyPem).toContain('-----BEGIN PRIVATE KEY-----');
    } else {
      expect(ed.error).toMatch(/not supported/i);
    }

    // Explicitly verify mock NotSupportedError fallback
    const mockSubtle = {
      generateKey: () => Promise.reject(Object.assign(new Error('Unsupported'), { name: 'NotSupportedError' })),
    } as unknown as SubtleCrypto;
    const unsupported = await generateKeypairPem('Ed25519', mockSubtle);
    expect(unsupported.error).toMatch(/not supported by Web Crypto/i);
    expect(unsupported.publicKeyPem).toBe('');

    const missingSubtle = await generateKeypairPem('ECDSA-P256', null);
    expect(missingSubtle.error).toMatch(/unavailable/i);
  });
});
