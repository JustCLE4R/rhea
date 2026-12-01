import { describe, expect, it } from 'vitest';
import {
  base64ToBytes,
  bytesToBase64,
  type CryptoDeps,
  decryptText,
  DEFAULT_ITERATIONS,
  encryptText,
  parseEnvelope,
  passwordStrength,
  serializeEnvelope,
} from './logic';

const FAST = 1_000; // keep tests quick; the UI always uses DEFAULT_ITERATIONS

describe('AES-GCM encrypt/decrypt', () => {
  it('round-trips Unicode text in both output formats', async () => {
    const text = 'Rahasia 🔐 — ünïcödé\nmulti-line';
    const encrypted = await encryptText(text, 'correct horse', { iterations: FAST });
    if (!encrypted.ok) throw new Error(encrypted.error);
    expect(encrypted.value).toMatchObject({ v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter: FAST });
    for (const format of ['base64', 'json'] as const) {
      const decrypted = await decryptText(serializeEnvelope(encrypted.value, format), 'correct horse');
      expect(decrypted).toEqual({ ok: true, value: text });
    }
  });

  it('round-trips empty plaintext', async () => {
    const encrypted = await encryptText('', 'pw', { iterations: FAST });
    if (!encrypted.ok) throw new Error(encrypted.error);
    expect(await decryptText(serializeEnvelope(encrypted.value, 'json'), 'pw')).toEqual({ ok: true, value: '' });
  });

  it('uses a fresh salt and IV every time', async () => {
    const a = await encryptText('same', 'pw', { iterations: FAST });
    const b = await encryptText('same', 'pw', { iterations: FAST });
    if (!a.ok || !b.ok) throw new Error('encrypt failed');
    expect(a.value.salt).not.toBe(b.value.salt);
    expect(a.value.iv).not.toBe(b.value.iv);
    expect(a.value.ct).not.toBe(b.value.ct);
    expect(base64ToBytes(a.value.salt)?.length).toBe(16);
    expect(base64ToBytes(a.value.iv)?.length).toBe(12);
  });

  it('defaults to 600,000 PBKDF2 iterations', () => {
    expect(DEFAULT_ITERATIONS).toBe(600_000);
  });

  it('is deterministic with injected randomness', async () => {
    const deps: CryptoDeps = { subtle: crypto.subtle, getRandomValues: (array) => array };
    const a = await encryptText('x', 'pw', { iterations: FAST, deps });
    const b = await encryptText('x', 'pw', { iterations: FAST, deps });
    expect(a).toEqual(b);
  });

  it('fails authentication on a wrong password or tampered ciphertext', async () => {
    const encrypted = await encryptText('secret', 'pw', { iterations: FAST });
    if (!encrypted.ok) throw new Error(encrypted.error);
    const wrong = await decryptText(serializeEnvelope(encrypted.value, 'json'), 'PW');
    expect(wrong).toEqual({ ok: false, error: expect.stringContaining('authentication tag mismatch') });
    const ct = base64ToBytes(encrypted.value.ct);
    if (!ct) throw new Error('bad ct');
    ct[0] = (ct[0] ?? 0) ^ 1;
    const tampered = await decryptText(JSON.stringify({ ...encrypted.value, ct: bytesToBase64(ct) }), 'pw');
    expect(tampered.ok).toBe(false);
  });

  it('requires a password', async () => {
    expect(await encryptText('x', '')).toEqual({ ok: false, error: 'Enter a password.' });
  });
});

describe('parseEnvelope', () => {
  const valid = { v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter: 600000, salt: bytesToBase64(new Uint8Array(16)), iv: bytesToBase64(new Uint8Array(12)), ct: bytesToBase64(new Uint8Array(20)) };

  it.each([
    ['', 'Paste the encrypted text.'],
    ['not base64 !!!', 'This is not a Utilix AES envelope'],
    ['{"v":2}', 'Unsupported envelope'],
    [JSON.stringify({ ...valid, iter: 50_000_000 }), 'Iteration count must be between'],
    [JSON.stringify({ ...valid, iv: bytesToBase64(new Uint8Array(8)) }), 'The IV must be 12 bytes.'],
    [JSON.stringify({ ...valid, ct: bytesToBase64(new Uint8Array(4)) }), 'truncated'],
    [JSON.stringify({ ...valid, salt: 'zz' }), 'salt'],
  ])('rejects %s', (input, error) => {
    const result = parseEnvelope(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(error);
  });

  it('accepts JSON and Base64 forms', () => {
    expect(parseEnvelope(JSON.stringify(valid)).ok).toBe(true);
    expect(parseEnvelope(bytesToBase64(new TextEncoder().encode(JSON.stringify(valid)))).ok).toBe(true);
  });
});

describe('helpers', () => {
  it('converts Base64 (incl. URL-safe and unpadded) and rejects garbage', () => {
    expect(bytesToBase64(new Uint8Array([0, 255, 16]))).toBe('AP8Q');
    expect(Array.from(base64ToBytes('AP8Q') ?? [])).toEqual([0, 255, 16]);
    expect(Array.from(base64ToBytes('_-8') ?? [])).toEqual([255, 239]);
    expect(base64ToBytes('@@@')).toBeNull();
    expect(base64ToBytes('')).toBeNull();
  });

  it('estimates password strength', () => {
    expect(passwordStrength('').label).toBe('Empty');
    expect(passwordStrength('abc').label).toBe('Weak');
    expect(passwordStrength('correct horse battery staple').label).toBe('Very strong');
  });
});
