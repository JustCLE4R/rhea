import { beforeAll, describe, expect, it } from 'vitest';
import {
  base64ToBytes,
  decryptWithPrivateKey,
  derToPem,
  encryptWithPublicKey,
  generateRsaKeyPair,
  importPublicKey,
  maxPlaintextBytes,
  parseCiphertext,
  pemToDer,
  serializeEnvelope,
} from './logic';

let keys: { publicKeyPem: string; privateKeyPem: string };
let otherKeys: { publicKeyPem: string; privateKeyPem: string };

beforeAll(async () => {
  [keys, otherKeys] = await Promise.all([generateRsaKeyPair(2048), generateRsaKeyPair(2048)]);
}, 30_000);

describe('limits', () => {
  it('computes the RSA-OAEP-SHA256 plaintext limit', () => {
    expect(maxPlaintextBytes(2048)).toBe(190);
    expect(maxPlaintextBytes(3072)).toBe(318);
    expect(maxPlaintextBytes(4096)).toBe(446);
    expect(maxPlaintextBytes(512)).toBe(0);
  });
});

describe('PEM handling', () => {
  it('produces 64-column SPKI/PKCS#8 PEM', () => {
    expect(keys.publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----\n')).toBe(true);
    expect(keys.privateKeyPem.startsWith('-----BEGIN PRIVATE KEY-----\n')).toBe(true);
    expect(keys.publicKeyPem.split('\n').slice(1, -2).every((line) => line.length === 64)).toBe(true);
    expect(derToPem(new Uint8Array([1, 2, 3]), 'TEST')).toBe('-----BEGIN TEST-----\nAQID\n-----END TEST-----');
  });

  it('explains unsupported or mismatched PEM types', () => {
    expect(pemToDer('', 'PUBLIC KEY')).toEqual({ ok: false, error: 'Paste a public key.' });
    const pkcs1 = pemToDer('-----BEGIN RSA PUBLIC KEY-----\nAAAA\n-----END RSA PUBLIC KEY-----', 'PUBLIC KEY');
    expect(pkcs1.ok === false && pkcs1.error).toContain('openssl rsa -RSAPublicKey_in');
    const wrongKind = pemToDer(keys.privateKeyPem, 'PUBLIC KEY');
    expect(wrongKind.ok === false && wrongKind.error).toContain('private key');
    const encrypted = pemToDer('-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----', 'PRIVATE KEY');
    expect(encrypted.ok === false && encrypted.error).toContain('Password-protected');
  });

  it('rejects non-RSA keys', async () => {
    const ec = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pem = derToPem(await crypto.subtle.exportKey('spki', ec.publicKey), 'PUBLIC KEY');
    const result = await importPublicKey(pem);
    expect(result.ok === false && result.error).toContain('not an RSA public key');
  });

  it('reads the modulus size', async () => {
    const result = await importPublicKey(keys.publicKeyPem);
    expect(result.ok && result.value.modulusBits).toBe(2048);
  });
});

describe('encrypt/decrypt', () => {
  it('round-trips short text directly with RSA-OAEP (raw output is openssl-compatible)', async () => {
    const result = await encryptWithPublicKey('Halo 👋', keys.publicKeyPem, { allowHybrid: true });
    if (!result.ok) throw new Error(result.error);
    expect(result.value.envelope.mode).toBe('rsa');
    expect(base64ToBytes(result.value.raw ?? '')?.length).toBe(256);
    expect(await decryptWithPrivateKey(serializeEnvelope(result.value.envelope), keys.privateKeyPem)).toEqual({ ok: true, value: 'Halo 👋' });
    expect(await decryptWithPrivateKey(result.value.raw ?? '', keys.privateKeyPem)).toEqual({ ok: true, value: 'Halo 👋' });
  });

  it('switches to hybrid RSA+AES-GCM for large text, or explains the limit', async () => {
    const big = 'x'.repeat(5000);
    const refused = await encryptWithPublicKey(big, keys.publicKeyPem, { allowHybrid: false });
    expect(refused.ok === false && refused.error).toContain('at most 190 bytes');
    const hybrid = await encryptWithPublicKey(big, keys.publicKeyPem, { allowHybrid: true });
    if (!hybrid.ok) throw new Error(hybrid.error);
    expect(hybrid.value.envelope.mode).toBe('hybrid');
    expect(hybrid.value.raw).toBeNull();
    expect(await decryptWithPrivateKey(serializeEnvelope(hybrid.value.envelope), keys.privateKeyPem)).toEqual({ ok: true, value: big });
  });

  it('uses the boundary exactly: 190 bytes direct, 191 bytes hybrid', async () => {
    const at = await encryptWithPublicKey('a'.repeat(190), keys.publicKeyPem, { allowHybrid: true });
    const over = await encryptWithPublicKey('a'.repeat(191), keys.publicKeyPem, { allowHybrid: true });
    expect(at.ok && at.value.envelope.mode).toBe('rsa');
    expect(over.ok && over.value.envelope.mode).toBe('hybrid');
  });

  it('fails cleanly with the wrong private key or tampered data', async () => {
    const result = await encryptWithPublicKey('secret', keys.publicKeyPem, { allowHybrid: true });
    if (!result.ok) throw new Error(result.error);
    const wrong = await decryptWithPrivateKey(serializeEnvelope(result.value.envelope), otherKeys.privateKeyPem);
    expect(wrong.ok === false && wrong.error).toContain('does not match');
    const hybrid = await encryptWithPublicKey('y'.repeat(400), keys.publicKeyPem, { allowHybrid: true });
    if (!hybrid.ok || hybrid.value.envelope.mode !== 'hybrid') throw new Error('expected hybrid');
    const ct = base64ToBytes(hybrid.value.envelope.ct);
    if (!ct) throw new Error('bad ct');
    ct[0] = (ct[0] ?? 0) ^ 1;
    const tampered = { ...hybrid.value.envelope, ct: btoa(String.fromCharCode(...ct)) };
    expect((await decryptWithPrivateKey(JSON.stringify(tampered), keys.privateKeyPem)).ok).toBe(false);
  });

  it('reports a ciphertext/key size mismatch', async () => {
    const short = btoa('x'.repeat(10));
    const result = await decryptWithPrivateKey(short, keys.privateKeyPem);
    expect(result.ok === false && result.error).toContain('expects 256');
  });
});

describe('parseCiphertext', () => {
  it.each([
    ['', 'Paste the ciphertext.'],
    ['{bad json', 'The JSON envelope is invalid.'],
    ['{"v":2}', 'Unsupported envelope version.'],
    ['{"v":1,"mode":"x"}', 'Unsupported envelope'],
    ['{"v":1,"mode":"hybrid","ek":"AAAA","iv":"AAAA","ct":"AAAA"}', 'corrupted'],
    ['@@@ not base64', 'Expected a JSON envelope or Base64 ciphertext.'],
  ])('rejects %s', (input, error) => {
    const result = parseCiphertext(input);
    expect(result.ok === false && result.error).toContain(error);
  });
});
