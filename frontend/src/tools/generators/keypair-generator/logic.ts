/**
 * Pure Web Crypto asymmetric keypair generator (RSA-OAEP, RSA-PSS, ECDSA, Ed25519)
 * exporting SPKI Public Key and PKCS#8 Private Key as PEM.
 * No React, no DOM UI, never throws on user input or unsupported browser algorithms.
 */

export type KeyAlgorithmId =
  | 'ECDSA-P256'
  | 'ECDSA-P384'
  | 'Ed25519'
  | 'RSA-OAEP-2048'
  | 'RSA-OAEP-4096'
  | 'RSA-PSS-2048'
  | 'RSA-PSS-4096';

export interface KeyAlgorithmSpec {
  id: KeyAlgorithmId;
  label: string;
  family: 'ECDSA' | 'EdDSA' | 'RSA';
  summary: string;
}

export const KEY_ALGORITHMS: readonly KeyAlgorithmSpec[] = [
  {
    id: 'ECDSA-P256',
    label: 'ECDSA P-256 (prime256v1)',
    family: 'ECDSA',
    summary: 'Fast, compact elliptic-curve signing keypair (ES256 / TLS / JWT).',
  },
  {
    id: 'ECDSA-P384',
    label: 'ECDSA P-384 (secp384r1)',
    family: 'ECDSA',
    summary: 'Higher security-margin elliptic-curve signing keypair (ES384).',
  },
  {
    id: 'Ed25519',
    label: 'Ed25519 (EdDSA)',
    family: 'EdDSA',
    summary: 'Modern Curve25519 signing keypair (SSH, JWT EdDSA, modern APIs).',
  },
  {
    id: 'RSA-OAEP-2048',
    label: 'RSA-OAEP 2048-bit (SHA-256)',
    family: 'RSA',
    summary: 'Standard asymmetric encryption/decryption keypair.',
  },
  {
    id: 'RSA-OAEP-4096',
    label: 'RSA-OAEP 4096-bit (SHA-256)',
    family: 'RSA',
    summary: 'High-strength 4096-bit RSA encryption keypair (slower to generate).',
  },
  {
    id: 'RSA-PSS-2048',
    label: 'RSA-PSS 2048-bit (SHA-256)',
    family: 'RSA',
    summary: 'Probabilistic RSA digital-signature keypair (PS256).',
  },
  {
    id: 'RSA-PSS-4096',
    label: 'RSA-PSS 4096-bit (SHA-256)',
    family: 'RSA',
    summary: 'High-strength 4096-bit RSA-PSS digital-signature keypair.',
  },
];

export interface KeypairGenerationResult {
  publicKeyPem: string;
  privateKeyPem: string;
  fingerprintSha256: string;
  algorithmLabel: string;
  error: string | null;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Encodes raw DER bytes to Base64 without `btoa` stack-overflow risks. */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? (bytes[i + 1] ?? 0) : 0;
    const b2 = hasB2 ? (bytes[i + 2] ?? 0) : 0;

    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >> 18) & 0x3f];
    out += BASE64_CHARS[(triplet >> 12) & 0x3f];
    out += hasB1 ? BASE64_CHARS[(triplet >> 6) & 0x3f] : '=';
    out += hasB2 ? BASE64_CHARS[triplet & 0x3f] : '=';
  }
  return out;
}

/** Formats an ArrayBuffer as RFC 7468 PEM with 64-character Base64 lines. */
export function arrayBufferToPem(
  buffer: ArrayBuffer,
  label: 'PUBLIC KEY' | 'PRIVATE KEY',
): string {
  const b64 = bytesToBase64(new Uint8Array(buffer));
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 64) {
    lines.push(b64.slice(i, i + 64));
  }
  const body = lines.length > 0 ? `${lines.join('\n')}\n` : '';
  return `-----BEGIN ${label}-----\n${body}-----END ${label}-----`;
}

function bytesToColonHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(':');
}

function isCryptoKeyPair(value: CryptoKeyPair | CryptoKey): value is CryptoKeyPair {
  return 'publicKey' in value && 'privateKey' in value;
}

function buildGenerateParams(algorithmId: KeyAlgorithmId): {
  algorithm: RsaHashedKeyGenParams | EcKeyGenParams | AlgorithmIdentifier;
  usages: KeyUsage[];
} {
  const publicExponent = new Uint8Array([0x01, 0x00, 0x01]);
  switch (algorithmId) {
    case 'RSA-OAEP-2048':
      return {
        algorithm: { name: 'RSA-OAEP', modulusLength: 2048, publicExponent, hash: 'SHA-256' },
        usages: ['encrypt', 'decrypt'],
      };
    case 'RSA-OAEP-4096':
      return {
        algorithm: { name: 'RSA-OAEP', modulusLength: 4096, publicExponent, hash: 'SHA-256' },
        usages: ['encrypt', 'decrypt'],
      };
    case 'RSA-PSS-2048':
      return {
        algorithm: { name: 'RSA-PSS', modulusLength: 2048, publicExponent, hash: 'SHA-256' },
        usages: ['sign', 'verify'],
      };
    case 'RSA-PSS-4096':
      return {
        algorithm: { name: 'RSA-PSS', modulusLength: 4096, publicExponent, hash: 'SHA-256' },
        usages: ['sign', 'verify'],
      };
    case 'ECDSA-P256':
      return {
        algorithm: { name: 'ECDSA', namedCurve: 'P-256' },
        usages: ['sign', 'verify'],
      };
    case 'ECDSA-P384':
      return {
        algorithm: { name: 'ECDSA', namedCurve: 'P-384' },
        usages: ['sign', 'verify'],
      };
    case 'Ed25519':
      return {
        algorithm: { name: 'Ed25519' },
        usages: ['sign', 'verify'],
      };
  }
}

/**
 * Generates an extractable asymmetric keypair via Web Crypto and exports SPKI & PKCS#8 PEMs.
 * Gracefully catches unsupported algorithms (such as Ed25519 on older runtimes). Never throws.
 */
export async function generateKeypairPem(
  algorithmId: KeyAlgorithmId = 'ECDSA-P256',
  subtle: SubtleCrypto | null = globalThis.crypto?.subtle ?? null,
): Promise<KeypairGenerationResult> {
  const spec = KEY_ALGORITHMS.find((item) => item.id === algorithmId);
  const algorithmLabel = spec?.label ?? algorithmId;

  if (!subtle) {
    return {
      publicKeyPem: '',
      privateKeyPem: '',
      fingerprintSha256: '',
      algorithmLabel,
      error:
        'Web Crypto (crypto.subtle) is unavailable. Open this tool in a secure context (HTTPS or localhost).',
    };
  }

  try {
    const { algorithm, usages } = buildGenerateParams(algorithmId);
    const generated = await subtle.generateKey(algorithm, true, usages);

    if (!isCryptoKeyPair(generated)) {
      return {
        publicKeyPem: '',
        privateKeyPem: '',
        fingerprintSha256: '',
        algorithmLabel,
        error: 'Unexpected symmetric key returned by Web Crypto.',
      };
    }

    const [spkiBuffer, pkcs8Buffer] = await Promise.all([
      subtle.exportKey('spki', generated.publicKey),
      subtle.exportKey('pkcs8', generated.privateKey),
    ]);

    const digestBuffer = await subtle.digest('SHA-256', spkiBuffer);

    return {
      publicKeyPem: arrayBufferToPem(spkiBuffer, 'PUBLIC KEY'),
      privateKeyPem: arrayBufferToPem(pkcs8Buffer, 'PRIVATE KEY'),
      fingerprintSha256: bytesToColonHex(new Uint8Array(digestBuffer)),
      algorithmLabel,
      error: null,
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const detail = err instanceof Error ? err.message : String(err);

    if (name === 'NotSupportedError' || /not supported|unrecognized/i.test(detail)) {
      return {
        publicKeyPem: '',
        privateKeyPem: '',
        fingerprintSha256: '',
        algorithmLabel,
        error: `${algorithmLabel} is not supported by Web Crypto in this browser environment. Try ECDSA P-256/P-384 or RSA instead.`,
      };
    }

    return {
      publicKeyPem: '',
      privateKeyPem: '',
      fingerprintSha256: '',
      algorithmLabel,
      error: `Failed to generate ${algorithmLabel} keypair: ${detail}`,
    };
  }
}
