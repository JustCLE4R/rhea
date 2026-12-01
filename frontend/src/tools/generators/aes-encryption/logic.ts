/**
 * AES-256-GCM text encryption with PBKDF2-SHA256 key derivation (Web Crypto only; no DOM).
 * Every encryption uses a fresh random 16-byte salt and 12-byte IV. Output is a self-describing
 * envelope (JSON, optionally Base64-wrapped) so decryption needs only the password.
 */

export const ENVELOPE_VERSION = 1;
export const DEFAULT_ITERATIONS = 600_000; // OWASP 2023 recommendation for PBKDF2-HMAC-SHA256
export const MIN_ITERATIONS = 1_000;
export const MAX_ITERATIONS = 10_000_000;
export const WEAK_ITERATIONS = 100_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const MAX_PLAINTEXT_BYTES = 10 * 1024 * 1024;

export interface AesEnvelope {
  v: 1;
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iter: number;
  salt: string; // base64
  iv: string; // base64
  ct: string; // base64 (ciphertext || 16-byte GCM tag)
}

export type OutputFormat = 'base64' | 'json';

export interface CryptoDeps {
  subtle: SubtleCrypto;
  getRandomValues: (array: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
}

const defaultDeps = (): CryptoDeps => ({ subtle: globalThis.crypto.subtle, getRandomValues: (a) => globalThis.crypto.getRandomValues(a) });

export type CryptoResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  const normalized = value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (normalized === '' || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) return null;
  try {
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function deriveKey(deps: CryptoDeps, password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await deps.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return deps.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function serializeEnvelope(envelope: AesEnvelope, format: OutputFormat): string {
  const json = JSON.stringify(envelope);
  return format === 'json' ? JSON.stringify(envelope, null, 2) : bytesToBase64(new TextEncoder().encode(json));
}

/** Accepts pretty/compact JSON or the Base64-wrapped form. */
export function parseEnvelope(input: string): CryptoResult<AesEnvelope> {
  const text = input.trim();
  if (text === '') return { ok: false, error: 'Paste the encrypted text.' };
  let json = text;
  if (!text.startsWith('{')) {
    const bytes = base64ToBytes(text);
    if (!bytes) return { ok: false, error: 'This is not a Utilix AES envelope (expected JSON or Base64).' };
    json = new TextDecoder().decode(bytes);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'This is not a Utilix AES envelope (expected JSON or Base64).' };
  }
  const env = parsed as Partial<AesEnvelope>;
  if (typeof parsed !== 'object' || parsed === null || env.v !== ENVELOPE_VERSION || env.alg !== 'AES-256-GCM' || env.kdf !== 'PBKDF2-SHA256') {
    return { ok: false, error: 'Unsupported envelope: expected v1, AES-256-GCM, PBKDF2-SHA256.' };
  }
  if (typeof env.iter !== 'number' || !Number.isInteger(env.iter) || env.iter < MIN_ITERATIONS || env.iter > MAX_ITERATIONS) {
    return { ok: false, error: `Iteration count must be between ${MIN_ITERATIONS.toLocaleString('en-US')} and ${MAX_ITERATIONS.toLocaleString('en-US')}.` };
  }
  const salt = typeof env.salt === 'string' ? base64ToBytes(env.salt) : null;
  const iv = typeof env.iv === 'string' ? base64ToBytes(env.iv) : null;
  const ct = typeof env.ct === 'string' ? base64ToBytes(env.ct) : null;
  if (!salt || salt.length < 8) return { ok: false, error: 'The salt is missing or invalid.' };
  if (!iv || iv.length !== IV_BYTES) return { ok: false, error: 'The IV must be 12 bytes.' };
  if (!ct || ct.length < 16) return { ok: false, error: 'The ciphertext is missing or truncated.' };
  return { ok: true, value: env as AesEnvelope };
}

export async function encryptText(
  plaintext: string,
  password: string,
  options: { iterations?: number; deps?: CryptoDeps } = {},
): Promise<CryptoResult<AesEnvelope>> {
  if (password === '') return { ok: false, error: 'Enter a password.' };
  const data = new TextEncoder().encode(plaintext);
  if (data.length > MAX_PLAINTEXT_BYTES) return { ok: false, error: 'The text is larger than 10 MB.' };
  const deps = options.deps ?? defaultDeps();
  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  const salt = deps.getRandomValues(new Uint8Array(new ArrayBuffer(SALT_BYTES)));
  const iv = deps.getRandomValues(new Uint8Array(new ArrayBuffer(IV_BYTES)));
  try {
    const key = await deriveKey(deps, password, salt, iterations);
    const ciphertext = new Uint8Array(await deps.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
    return {
      ok: true,
      value: { v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter: iterations, salt: bytesToBase64(salt), iv: bytesToBase64(iv), ct: bytesToBase64(ciphertext) },
    };
  } catch {
    return { ok: false, error: 'Encryption failed in this browser.' };
  }
}

export async function decryptText(input: string, password: string, deps: CryptoDeps = defaultDeps()): Promise<CryptoResult<string>> {
  const parsed = parseEnvelope(input);
  if (!parsed.ok) return parsed;
  if (password === '') return { ok: false, error: 'Enter the password.' };
  const env = parsed.value;
  const salt = base64ToBytes(env.salt);
  const iv = base64ToBytes(env.iv);
  const ct = base64ToBytes(env.ct);
  if (!salt || !iv || !ct) return { ok: false, error: 'The envelope is corrupted.' };
  try {
    const key = await deriveKey(deps, password, salt, env.iter);
    const plain = await deps.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return { ok: true, value: new TextDecoder('utf-8', { fatal: false }).decode(plain) };
  } catch {
    // AES-GCM authentication failure: wrong password or modified data (they are indistinguishable by design).
    return { ok: false, error: 'Decryption failed: wrong password, or the data was modified or corrupted (authentication tag mismatch).' };
  }
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  bits: number;
}

/** Rough entropy estimate (character-pool × length); a hint, not a guarantee. */
export function passwordStrength(password: string): PasswordStrength {
  if (password === '') return { score: 0, label: 'Empty', bits: 0 };
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 33;
  const bits = Math.round([...password].length * Math.log2(Math.max(pool, 2)));
  if (bits < 40) return { score: 1, label: 'Weak', bits };
  if (bits < 60) return { score: 2, label: 'Fair', bits };
  if (bits < 80) return { score: 3, label: 'Strong', bits };
  return { score: 4, label: 'Very strong', bits };
}
