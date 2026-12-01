/**
 * RSA-OAEP (SHA-256) encryption with Web Crypto (no DOM). Keys are SPKI ("PUBLIC KEY") and PKCS#8
 * ("PRIVATE KEY") PEM — the format `keypair-generator` and `openssl genpkey` produce.
 *
 * RSA can only encrypt a few hundred bytes (k − 2·hLen − 2). Larger messages use a hybrid envelope:
 * a random AES-256-GCM key encrypts the data and RSA-OAEP wraps that key.
 */

export const OAEP_HASH_BYTES = 32; // SHA-256
export const MAX_INPUT_BYTES = 10 * 1024 * 1024;

export type CryptoResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface DirectEnvelope {
  v: 1;
  mode: 'rsa';
  alg: 'RSA-OAEP-256';
  ct: string;
}

export interface HybridEnvelope {
  v: 1;
  mode: 'hybrid';
  alg: 'RSA-OAEP-256+A256GCM';
  ek: string; // RSA-OAEP-wrapped 32-byte AES key
  iv: string;
  ct: string;
}

export type RsaEnvelope = DirectEnvelope | HybridEnvelope;
export type OutputFormat = 'envelope' | 'raw';

const subtle = () => globalThis.crypto.subtle;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  const normalized = value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (normalized === '' || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) return null;
  try {
    const binary = atob(normalized + '='.repeat((4 - (normalized.length % 4)) % 4));
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function derToPem(der: ArrayBuffer | Uint8Array, label: string): string {
  const b64 = bytesToBase64(der instanceof Uint8Array ? der : new Uint8Array(der));
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

export function pemToDer(pem: string, label: 'PUBLIC KEY' | 'PRIVATE KEY'): CryptoResult<Uint8Array<ArrayBuffer>> {
  const text = pem.trim();
  if (text === '') return { ok: false, error: `Paste a ${label === 'PUBLIC KEY' ? 'public' : 'private'} key.` };
  if (/-----BEGIN RSA (PUBLIC|PRIVATE) KEY-----/.test(text)) {
    const isPublic = text.includes('RSA PUBLIC KEY');
    return {
      ok: false,
      error: `This is a PKCS#1 "${isPublic ? 'RSA PUBLIC KEY' : 'RSA PRIVATE KEY'}". Convert it to ${isPublic ? 'SPKI' : 'PKCS#8'} first, e.g. ${
        isPublic ? 'openssl rsa -RSAPublicKey_in -in key.pem -pubout' : 'openssl pkcs8 -topk8 -nocrypt -in key.pem'
      }.`,
    };
  }
  if (/ENCRYPTED PRIVATE KEY/.test(text)) return { ok: false, error: 'Password-protected private keys are not supported. Decrypt it first (openssl pkcs8 -in key.pem).' };
  const match = new RegExp(`-----BEGIN ${label}-----([\\s\\S]*?)-----END ${label}-----`).exec(text);
  if (!match) {
    const other = label === 'PUBLIC KEY' ? 'PRIVATE KEY' : 'PUBLIC KEY';
    if (text.includes(`BEGIN ${other}`)) return { ok: false, error: `This is a ${other.toLowerCase()}; a ${label.toLowerCase()} is needed here.` };
    return { ok: false, error: `Expected a PEM block "-----BEGIN ${label}-----".` };
  }
  const der = base64ToBytes(match[1] ?? '');
  if (!der || der.length < 32) return { ok: false, error: 'The PEM body is not valid Base64.' };
  return { ok: true, value: der };
}

export interface ImportedKey {
  key: CryptoKey;
  modulusBits: number;
}

function modulusOf(key: CryptoKey): number {
  return (key.algorithm as RsaHashedKeyAlgorithm).modulusLength ?? 0;
}

export async function importPublicKey(pem: string): Promise<CryptoResult<ImportedKey>> {
  const der = pemToDer(pem, 'PUBLIC KEY');
  if (!der.ok) return der;
  try {
    const key = await subtle().importKey('spki', der.value, { name: 'RSA-OAEP', hash: 'SHA-256' }, true, ['encrypt', 'wrapKey']);
    return { ok: true, value: { key, modulusBits: modulusOf(key) } };
  } catch {
    return { ok: false, error: 'This is not an RSA public key (EC/Ed25519 keys cannot encrypt with RSA-OAEP).' };
  }
}

export async function importPrivateKey(pem: string): Promise<CryptoResult<ImportedKey>> {
  const der = pemToDer(pem, 'PRIVATE KEY');
  if (!der.ok) return der;
  try {
    const key = await subtle().importKey('pkcs8', der.value, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt', 'unwrapKey']);
    return { ok: true, value: { key, modulusBits: modulusOf(key) } };
  } catch {
    return { ok: false, error: 'This is not an RSA private key (EC/Ed25519 keys cannot decrypt RSA-OAEP).' };
  }
}

/** Maximum RSA-OAEP plaintext: k − 2·hLen − 2 bytes (k = modulus bytes). */
export function maxPlaintextBytes(modulusBits: number, hashBytes = OAEP_HASH_BYTES): number {
  return Math.max(0, Math.floor(modulusBits / 8) - 2 * hashBytes - 2);
}

export interface EncryptOutcome {
  envelope: RsaEnvelope;
  /** Raw Base64 RSA ciphertext, only for direct mode (openssl-compatible). */
  raw: string | null;
}

export async function encryptWithPublicKey(plaintext: string, publicKeyPem: string, options: { allowHybrid: boolean }): Promise<CryptoResult<EncryptOutcome>> {
  const imported = await importPublicKey(publicKeyPem);
  if (!imported.ok) return imported;
  const data = new TextEncoder().encode(plaintext);
  if (data.length > MAX_INPUT_BYTES) return { ok: false, error: 'The text is larger than 10 MB.' };
  const limit = maxPlaintextBytes(imported.value.modulusBits);
  try {
    if (data.length <= limit) {
      const ct = new Uint8Array(await subtle().encrypt({ name: 'RSA-OAEP' }, imported.value.key, data));
      const b64 = bytesToBase64(ct);
      return { ok: true, value: { envelope: { v: 1, mode: 'rsa', alg: 'RSA-OAEP-256', ct: b64 }, raw: b64 } };
    }
    if (!options.allowHybrid) {
      return { ok: false, error: `The text is ${data.length} bytes; RSA-OAEP with this ${imported.value.modulusBits}-bit key can encrypt at most ${limit} bytes. Enable hybrid encryption for larger data.` };
    }
    const aesKey = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
    const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, aesKey, data));
    const ek = new Uint8Array(await subtle().wrapKey('raw', aesKey, imported.value.key, { name: 'RSA-OAEP' }));
    return {
      ok: true,
      value: { envelope: { v: 1, mode: 'hybrid', alg: 'RSA-OAEP-256+A256GCM', ek: bytesToBase64(ek), iv: bytesToBase64(iv), ct: bytesToBase64(ct) }, raw: null },
    };
  } catch {
    return { ok: false, error: 'Encryption failed in this browser.' };
  }
}

export function serializeEnvelope(envelope: RsaEnvelope): string {
  return JSON.stringify(envelope, null, 2);
}

/** Accepts our JSON envelope or a raw Base64 RSA-OAEP ciphertext (e.g. from openssl). */
export function parseCiphertext(input: string): CryptoResult<RsaEnvelope> {
  const text = input.trim();
  if (text === '') return { ok: false, error: 'Paste the ciphertext.' };
  if (text.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: 'The JSON envelope is invalid.' };
    }
    const env = parsed as Partial<HybridEnvelope> & Partial<DirectEnvelope>;
    if (env.v !== 1) return { ok: false, error: 'Unsupported envelope version.' };
    if (env.mode === 'rsa' && typeof env.ct === 'string' && base64ToBytes(env.ct)) return { ok: true, value: { v: 1, mode: 'rsa', alg: 'RSA-OAEP-256', ct: env.ct } };
    if (env.mode === 'hybrid' && typeof env.ek === 'string' && typeof env.iv === 'string' && typeof env.ct === 'string') {
      if (!base64ToBytes(env.ek) || base64ToBytes(env.iv)?.length !== 12 || !base64ToBytes(env.ct)) return { ok: false, error: 'The hybrid envelope is corrupted.' };
      return { ok: true, value: { v: 1, mode: 'hybrid', alg: 'RSA-OAEP-256+A256GCM', ek: env.ek, iv: env.iv, ct: env.ct } };
    }
    return { ok: false, error: 'Unsupported envelope: expected mode "rsa" or "hybrid".' };
  }
  if (!base64ToBytes(text)) return { ok: false, error: 'Expected a JSON envelope or Base64 ciphertext.' };
  return { ok: true, value: { v: 1, mode: 'rsa', alg: 'RSA-OAEP-256', ct: text.replace(/\s+/g, '') } };
}

export async function decryptWithPrivateKey(input: string, privateKeyPem: string): Promise<CryptoResult<string>> {
  const parsed = parseCiphertext(input);
  if (!parsed.ok) return parsed;
  const imported = await importPrivateKey(privateKeyPem);
  if (!imported.ok) return imported;
  const env = parsed.value;
  try {
    if (env.mode === 'rsa') {
      const ct = base64ToBytes(env.ct);
      if (!ct) return { ok: false, error: 'The ciphertext is not valid Base64.' };
      if (ct.length !== imported.value.modulusBits / 8) {
        return { ok: false, error: `The ciphertext is ${ct.length} bytes but this ${imported.value.modulusBits}-bit key expects ${imported.value.modulusBits / 8}. Wrong key?` };
      }
      return { ok: true, value: new TextDecoder().decode(await subtle().decrypt({ name: 'RSA-OAEP' }, imported.value.key, ct)) };
    }
    const ek = base64ToBytes(env.ek);
    const iv = base64ToBytes(env.iv);
    const ct = base64ToBytes(env.ct);
    if (!ek || !iv || !ct) return { ok: false, error: 'The hybrid envelope is corrupted.' };
    const aesKey = await subtle().unwrapKey('raw', ek, imported.value.key, { name: 'RSA-OAEP' }, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return { ok: true, value: new TextDecoder().decode(await subtle().decrypt({ name: 'AES-GCM', iv }, aesKey, ct)) };
  } catch {
    return { ok: false, error: 'Decryption failed: this private key does not match, the padding/hash differs (needs OAEP with SHA-256), or the data was modified.' };
  }
}

export async function generateRsaKeyPair(modulusBits: 2048 | 3072 | 4096): Promise<{ publicKeyPem: string; privateKeyPem: string }> {
  const pair = await subtle().generateKey({ name: 'RSA-OAEP', modulusLength: modulusBits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const [spki, pkcs8] = await Promise.all([subtle().exportKey('spki', pair.publicKey), subtle().exportKey('pkcs8', pair.privateKey)]);
  return { publicKeyPem: derToPem(spki, 'PUBLIC KEY'), privateKeyPem: derToPem(pkcs8, 'PRIVATE KEY') };
}
