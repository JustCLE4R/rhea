/**
 * Pure TypeScript ASN.1 DER X.509 certificate parser + Web Crypto SHA-256 fingerprinting.
 * Parses Subject, Issuer, Serial, Version, Validity, SANs (DNS/IP/URI/Email), Basic Constraints,
 * Public Key Algorithm/size, and Signature Algorithm locally.
 * Does NOT verify CA trust chains or OCSP/CRL revocation. Never throws on user input.
 */

export const SAMPLE_CERTIFICATE_PEM = `-----BEGIN CERTIFICATE-----
MIIB+TCCAZ6gAwIBAgIGBKGyw9TlMAoGCCqGSM49BAMCMEAxCzAJBgNVBAYTAlVT
MRMwEQYDVQQKDApVdGlsaXggTGFiMRwwGgYDVQQDDBN0b29scy55dWRpc3RpcmEu
ZGV2MB4XDTI1MDEwMTAwMDAwMFoXDTM1MDEwMTAwMDAwMFowQDELMAkGA1UEBhMC
VVMxEzARBgNVBAoMClV0aWxpeCBMYWIxHDAaBgNVBAMME3Rvb2xzLnl1ZGlzdGly
YS5kZXYwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAQJANHCcWgjzyh0+n/+jboV
DlmwH71EmOG0xwGunBwMNz3Za8f0IW2XPLluFuQ9L/ExtRkWyfRQmGkTzi7McxSO
o4GDMIGAMG0GA1UdEQRmMGSCE3Rvb2xzLnl1ZGlzdGlyYS5kZXaCFSoudG9vbHMu
eXVkaXN0aXJhLmRldocEfwAAAYYbaHR0cHM6Ly90b29scy55dWRpc3RpcmEuZGV2
gRNhZG1pbkB5dWRpc3RpcmEuZGV2MA8GA1UdEwEB/wQFMAMBAf8wCgYIKoZIzj0E
AwIDSQAwRgIhANp3+nKx9M5PHgV6g2BI6ZRi6bx3i3dif4HSPHcQWADOAiEAwN8X
ByumWe5968lFNqH6Dg4SkCxc8l0OanyQEs0RUWs=
-----END CERTIFICATE-----`;

export type CertValidityStatus = 'valid' | 'expired' | 'not-yet-valid';

export interface SubjectAltNameEntry {
  type: 'DNS' | 'IP' | 'URI' | 'Email';
  value: string;
}

export interface ParsedCertificate {
  version: string;
  serialNumberHex: string;
  signatureAlgorithm: string;
  signatureOid: string;
  issuerSummary: string;
  issuerFields: Record<string, string>;
  subjectSummary: string;
  subjectFields: Record<string, string>;
  validFromIso: string;
  validToIso: string;
  validityStatus: CertValidityStatus;
  daysRemaining: number;
  validityLabel: string;
  publicKeyAlgorithm: string;
  publicKeySizeLabel: string;
  subjectAltNames: SubjectAltNameEntry[];
  isCa: boolean;
  selfIssued: boolean;
  derByteLength: number;
  derBytes: Uint8Array<ArrayBuffer>;
}

export interface ParseCertificateResult {
  cert: ParsedCertificate | null;
  error: string | null;
}

interface Asn1Node {
  tag: number;
  headerLength: number;
  length: number;
  valueOffset: number;
  endOffset: number;
  bytes: Uint8Array;
}

const DN_OID_LABELS: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.5': 'serialNumber',
  '1.2.840.113549.1.9.1': 'emailAddress',
  '0.9.2342.19200300.100.1.25': 'DC',
};

const SIG_OID_NAMES: Record<string, string> = {
  '1.2.840.113549.1.1.5': 'SHA-1 with RSA (legacy)',
  '1.2.840.113549.1.1.11': 'SHA-256 with RSA',
  '1.2.840.113549.1.1.12': 'SHA-384 with RSA',
  '1.2.840.113549.1.1.13': 'SHA-512 with RSA',
  '1.2.840.113549.1.1.10': 'RSASSA-PSS',
  '1.2.840.10045.4.3.2': 'ECDSA with SHA-256',
  '1.2.840.10045.4.3.3': 'ECDSA with SHA-384',
  '1.2.840.10045.4.3.4': 'ECDSA with SHA-512',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
};

const EC_CURVE_OIDS: Record<string, { name: string; bits: number }> = {
  '1.2.840.10045.3.1.7': { name: 'P-256 (prime256v1)', bits: 256 },
  '1.3.132.0.34': { name: 'P-384 (secp384r1)', bits: 384 },
  '1.3.132.0.35': { name: 'P-521 (secp521r1)', bits: 521 },
  '1.3.132.0.10': { name: 'secp256k1', bits: 256 },
};

function readAsn1Node(buf: Uint8Array, offset: number): Asn1Node | null {
  if (offset < 0 || offset >= buf.length) return null;
  const tag = buf[offset];
  const lenFirst = buf[offset + 1];
  if (tag === undefined || lenFirst === undefined) return null;

  let length = 0;
  let headerLength = 2;

  if ((lenFirst & 0x80) === 0) {
    length = lenFirst;
  } else {
    const numOctets = lenFirst & 0x7f;
    if (numOctets === 0 || numOctets > 4 || offset + 2 + numOctets > buf.length) {
      return null;
    }
    for (let i = 0; i < numOctets; i += 1) {
      length = length * 256 + (buf[offset + 2 + i] ?? 0);
    }
    headerLength = 2 + numOctets;
  }

  const valueOffset = offset + headerLength;
  const endOffset = valueOffset + length;
  if (endOffset > buf.length) return null;

  return {
    tag,
    headerLength,
    length,
    valueOffset,
    endOffset,
    bytes: buf.subarray(valueOffset, endOffset),
  };
}

function readChildren(node: Asn1Node): Asn1Node[] | null {
  const children: Asn1Node[] = [];
  let cursor = node.valueOffset;
  const parentBuf = node.bytes;
  let relCursor = 0;
  while (relCursor < parentBuf.length) {
    const child = readAsn1Node(parentBuf, relCursor);
    if (!child) return null;
    children.push(child);
    relCursor = child.endOffset;
    cursor += child.headerLength + child.length;
  }
  void cursor;
  return children;
}

function decodeOid(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const first = bytes[0] ?? 0;
  const arc0 = first < 40 ? 0 : first < 80 ? 1 : 2;
  const arc1 = first - arc0 * 40;
  const parts: string[] = [String(arc0), String(arc1)];

  let value = 0n;
  for (let i = 1; i < bytes.length; i += 1) {
    const b = bytes[i] ?? 0;
    value = (value << 7n) | BigInt(b & 0x7f);
    if ((b & 0x80) === 0) {
      parts.push(value.toString(10));
      value = 0n;
    }
  }
  return parts.join('.');
}

function decodeAsn1String(node: Asn1Node): string {
  // BMPString (0x1e) = big-endian UTF-16
  if (node.tag === 0x1e) {
    let out = '';
    for (let i = 0; i + 1 < node.bytes.length; i += 2) {
      out += String.fromCharCode(((node.bytes[i] ?? 0) << 8) | (node.bytes[i + 1] ?? 0));
    }
    return out;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(node.bytes);
}

function bytesToColonHex(bytes: Uint8Array): string {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) {
    start += 1;
  }
  return Array.from(bytes.subarray(start), (b) =>
    b.toString(16).toUpperCase().padStart(2, '0'),
  ).join(':');
}

function parseAsn1Time(node: Asn1Node): Date | null {
  const raw = new TextDecoder('ascii').decode(node.bytes).trim();
  // UTCTime (0x17): YYMMDDHHMMSSZ
  if (node.tag === 0x17) {
    const m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(raw);
    if (!m) return null;
    const yy = Number(m[1]);
    const year = yy >= 50 ? 1900 + yy : 2000 + yy;
    return new Date(
      Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])),
    );
  }
  // GeneralizedTime (0x18): YYYYMMDDHHMMSS(.fff)Z
  if (node.tag === 0x18) {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.\d+)?Z$/.exec(raw);
    if (!m) return null;
    return new Date(
      Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6]),
      ),
    );
  }
  return null;
}

function parseDistinguishedName(seqNode: Asn1Node): {
  summary: string;
  fields: Record<string, string>;
} {
  const fields: Record<string, string> = {};
  const parts: string[] = [];
  const rdnSets = readChildren(seqNode) ?? [];

  for (const rdnSet of rdnSets) {
    const atvs = readChildren(rdnSet) ?? [];
    for (const atv of atvs) {
      const pair = readChildren(atv);
      if (!pair || pair.length < 2 || !pair[0] || !pair[1]) continue;
      const oid = decodeOid(pair[0].bytes);
      const key = DN_OID_LABELS[oid] ?? oid;
      const val = decodeAsn1String(pair[1]);
      fields[key] = fields[key] ? `${fields[key]}, ${val}` : val;
      parts.push(`${key}=${val}`);
    }
  }

  return { summary: parts.join(', ') || '(Empty)', fields };
}

function parsePublicKeyInfo(spkiNode: Asn1Node): { algorithm: string; sizeLabel: string } {
  const spkiChildren = readChildren(spkiNode);
  if (!spkiChildren || spkiChildren.length < 2 || !spkiChildren[0] || !spkiChildren[1]) {
    return { algorithm: 'Unknown', sizeLabel: 'Unknown' };
  }
  const algSeq = readChildren(spkiChildren[0]) ?? [];
  const algOid = algSeq[0] ? decodeOid(algSeq[0].bytes) : '';
  const bitString = spkiChildren[1].bytes;
  // First byte of BIT STRING is unused-bit count (0)
  const keyPayload = bitString.length > 1 ? bitString.subarray(1) : new Uint8Array(0);

  if (algOid === '1.2.840.113549.1.1.1') {
    // RSA: keyPayload is ASN.1 SEQUENCE { modulus INTEGER, publicExponent INTEGER }
    const rsaSeq = readAsn1Node(keyPayload, 0);
    const rsaParts = rsaSeq ? readChildren(rsaSeq) : null;
    const modNode = rsaParts?.[0];
    if (modNode) {
      let modBytes = modNode.bytes;
      while (modBytes.length > 1 && modBytes[0] === 0) {
        modBytes = modBytes.subarray(1);
      }
      return { algorithm: 'RSA', sizeLabel: `${modBytes.length * 8}-bit` };
    }
    return { algorithm: 'RSA', sizeLabel: 'Unknown' };
  }

  if (algOid === '1.2.840.10045.2.1') {
    const curveOid = algSeq[1] ? decodeOid(algSeq[1].bytes) : '';
    const curve = EC_CURVE_OIDS[curveOid];
    if (curve) {
      return { algorithm: `ECDSA (${curve.name})`, sizeLabel: `${curve.bits}-bit` };
    }
    return { algorithm: `ECDSA (${curveOid || 'custom curve'})`, sizeLabel: 'Elliptic Curve' };
  }

  if (algOid === '1.3.101.112') {
    return { algorithm: 'Ed25519', sizeLabel: '256-bit' };
  }

  return { algorithm: algOid || 'Unknown', sizeLabel: `${keyPayload.length * 8}-bit` };
}

function parseExtensions(extWrapper: Asn1Node): {
  sans: SubjectAltNameEntry[];
  isCa: boolean;
} {
  const sans: SubjectAltNameEntry[] = [];
  let isCa = false;

  const extSeqNode = readAsn1Node(extWrapper.bytes, 0);
  if (!extSeqNode) return { sans, isCa };
  const extList = readChildren(extSeqNode) ?? [];

  for (const ext of extList) {
    const parts = readChildren(ext);
    if (!parts || parts.length < 2 || !parts[0]) continue;
    const extOid = decodeOid(parts[0].bytes);
    const octetNode = parts[parts.length - 1];
    if (!octetNode || octetNode.tag !== 0x04) continue;

    if (extOid === '2.5.29.17') {
      // SubjectAltName ::= SEQUENCE OF GeneralName
      const gnSeq = readAsn1Node(octetNode.bytes, 0);
      const gnItems = gnSeq ? (readChildren(gnSeq) ?? []) : [];
      for (const gn of gnItems) {
        if (gn.tag === 0x82) {
          sans.push({ type: 'DNS', value: decodeAsn1String(gn) });
        } else if (gn.tag === 0x86) {
          sans.push({ type: 'URI', value: decodeAsn1String(gn) });
        } else if (gn.tag === 0x81) {
          sans.push({ type: 'Email', value: decodeAsn1String(gn) });
        } else if (gn.tag === 0x87) {
          if (gn.bytes.length === 4) {
            sans.push({
              type: 'IP',
              value: `${gn.bytes[0]}.${gn.bytes[1]}.${gn.bytes[2]}.${gn.bytes[3]}`,
            });
          } else if (gn.bytes.length === 16) {
            const groups: string[] = [];
            for (let i = 0; i < 16; i += 2) {
              groups.push(
                (((gn.bytes[i] ?? 0) << 8) | (gn.bytes[i + 1] ?? 0)).toString(16),
              );
            }
            sans.push({ type: 'IP', value: groups.join(':') });
          }
        }
      }
    } else if (extOid === '2.5.29.19') {
      // BasicConstraints ::= SEQUENCE { cA BOOLEAN DEFAULT FALSE, ... }
      const bcSeq = readAsn1Node(octetNode.bytes, 0);
      const bcChildren = bcSeq ? (readChildren(bcSeq) ?? []) : [];
      const first = bcChildren[0];
      if (first?.tag === 0x01 && (first.bytes[0] ?? 0) !== 0) {
        isCa = true;
      }
    }
  }

  return { sans, isCa };
}

function extractPemDerBytes(rawInput: string): {
  bytes: Uint8Array<ArrayBuffer> | null;
  error: string | null;
} {
  const trimmed = rawInput.trim();
  if (/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/i.test(trimmed)) {
    return {
      bytes: null,
      error: 'Input appears to be a private key, not an X.509 certificate ("-----BEGIN CERTIFICATE-----").',
    };
  }
  if (/-----BEGIN CERTIFICATE REQUEST-----/i.test(trimmed)) {
    return {
      bytes: null,
      error: 'Input is a Certificate Signing Request (CSR). Paste a signed X.509 certificate ("-----BEGIN CERTIFICATE-----").',
    };
  }

  let base64Body = trimmed;
  const certBlockMatch =
    /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/i.exec(trimmed);
  if (certBlockMatch) {
    base64Body = certBlockMatch[1] ?? '';
  } else if (trimmed.startsWith('-----BEGIN ')) {
    return {
      bytes: null,
      error: 'Unsupported PEM header. Expected "-----BEGIN CERTIFICATE-----".',
    };
  }

  const compact = base64Body.replace(/\s+/g, '');
  if (!compact || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 !== 0) {
    return {
      bytes: null,
      error: 'Invalid PEM/Base64 certificate encoding.',
    };
  }

  try {
    const binary = atob(compact);
    const buffer = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, error: null };
  } catch {
    return { bytes: null, error: 'Failed to decode Base64 PEM certificate body.' };
  }
}

/**
 * Parses an X.509 PEM certificate synchronously, evaluating expiry relative to `now`.
 * Empty input returns `{ cert: null, error: null }`. Never throws.
 */
export function parseX509Pem(
  input: string,
  now: Date = new Date(),
): ParseCertificateResult {
  if (!input.trim()) {
    return { cert: null, error: null };
  }

  const extracted = extractPemDerBytes(input);
  if (!extracted.bytes) {
    return { cert: null, error: extracted.error };
  }

  const der = extracted.bytes;
  const root = readAsn1Node(der, 0);
  if (!root || root.tag !== 0x30) {
    return {
      cert: null,
      error: 'Invalid ASN.1 DER structure: root element is not an X.509 Certificate SEQUENCE.',
    };
  }

  const topChildren = readChildren(root);
  if (!topChildren || topChildren.length < 3 || !topChildren[0] || !topChildren[1]) {
    return {
      cert: null,
      error: 'Truncated X.509 certificate: missing TBSCertificate or signature fields.',
    };
  }

  const tbsChildren = readChildren(topChildren[0]);
  if (!tbsChildren || tbsChildren.length < 6) {
    return {
      cert: null,
      error: 'Malformed TBSCertificate ASN.1 sequence.',
    };
  }

  let idx = 0;
  let version = 'v1';
  if (tbsChildren[0]?.tag === 0xa0) {
    const verInt = readAsn1Node(tbsChildren[0].bytes, 0);
    const verNum = (verInt?.bytes[0] ?? 0) + 1;
    version = `v${verNum}`;
    idx = 1;
  }

  const serialNode = tbsChildren[idx];
  const sigAlgNode = tbsChildren[idx + 1];
  const issuerNode = tbsChildren[idx + 2];
  const validityNode = tbsChildren[idx + 3];
  const subjectNode = tbsChildren[idx + 4];
  const spkiNode = tbsChildren[idx + 5];

  if (!serialNode || !sigAlgNode || !issuerNode || !validityNode || !subjectNode || !spkiNode) {
    return {
      cert: null,
      error: 'Certificate is missing required X.509 fields (serial, issuer, validity, or subject).',
    };
  }

  const serialNumberHex = bytesToColonHex(serialNode.bytes);
  const sigAlgChildren = readChildren(sigAlgNode) ?? [];
  const signatureOid = sigAlgChildren[0] ? decodeOid(sigAlgChildren[0].bytes) : '';
  const signatureAlgorithm = SIG_OID_NAMES[signatureOid] ?? (signatureOid || 'Unknown');

  const issuer = parseDistinguishedName(issuerNode);
  const subject = parseDistinguishedName(subjectNode);

  const validityChildren = readChildren(validityNode) ?? [];
  const validFrom = validityChildren[0] ? parseAsn1Time(validityChildren[0]) : null;
  const validTo = validityChildren[1] ? parseAsn1Time(validityChildren[1]) : null;
  if (!validFrom || !validTo) {
    return { cert: null, error: 'Unable to parse X.509 Validity timestamps.' };
  }

  const nowMs = now.getTime();
  const msPerDay = 86_400_000;
  let validityStatus: CertValidityStatus = 'valid';
  let daysRemaining = Math.floor((validTo.getTime() - nowMs) / msPerDay);
  let validityLabel = `Valid · ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} remaining`;

  if (nowMs < validFrom.getTime()) {
    validityStatus = 'not-yet-valid';
    const daysUntil = Math.ceil((validFrom.getTime() - nowMs) / msPerDay);
    daysRemaining = -daysUntil;
    validityLabel = `Not yet valid · starts in ${daysUntil} day${daysUntil === 1 ? '' : 's'}`;
  } else if (nowMs > validTo.getTime()) {
    validityStatus = 'expired';
    const daysAgo = Math.floor((nowMs - validTo.getTime()) / msPerDay);
    daysRemaining = -daysAgo;
    validityLabel = `Expired ${daysAgo} day${daysAgo === 1 ? '' : 's'} ago`;
  }

  const pubKey = parsePublicKeyInfo(spkiNode);

  let sans: SubjectAltNameEntry[] = [];
  let isCa = false;
  for (let extraIdx = idx + 6; extraIdx < tbsChildren.length; extraIdx += 1) {
    const node = tbsChildren[extraIdx];
    if (node?.tag === 0xa3) {
      const parsedExt = parseExtensions(node);
      sans = parsedExt.sans;
      isCa = parsedExt.isCa;
    }
  }

  return {
    cert: {
      version,
      serialNumberHex,
      signatureAlgorithm,
      signatureOid,
      issuerSummary: issuer.summary,
      issuerFields: issuer.fields,
      subjectSummary: subject.summary,
      subjectFields: subject.fields,
      validFromIso: validFrom.toISOString(),
      validToIso: validTo.toISOString(),
      validityStatus,
      daysRemaining,
      validityLabel,
      publicKeyAlgorithm: pubKey.algorithm,
      publicKeySizeLabel: pubKey.sizeLabel,
      subjectAltNames: sans,
      isCa,
      selfIssued: issuer.summary === subject.summary,
      derByteLength: der.length,
      derBytes: der,
    },
    error: null,
  };
}

/** Computes the colon-separated uppercase SHA-256 fingerprint of raw DER bytes via Web Crypto. */
export async function computeCertificateFingerprintSha256(
  derBytes: Uint8Array<ArrayBuffer>,
  subtle: SubtleCrypto | null = globalThis.crypto?.subtle ?? null,
): Promise<string | null> {
  if (!subtle) return null;
  try {
    const digest = await subtle.digest('SHA-256', derBytes);
    return Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).toUpperCase().padStart(2, '0'),
    ).join(':');
  } catch {
    return null;
  }
}

export function formatCertificateAsJson(
  cert: ParsedCertificate,
  fingerprintSha256: string | null,
): string {
  return JSON.stringify(
    {
      version: cert.version,
      serialNumber: cert.serialNumberHex,
      subject: cert.subjectFields,
      issuer: cert.issuerFields,
      selfIssued: cert.selfIssued,
      isCa: cert.isCa,
      validity: {
        notBefore: cert.validFromIso,
        notAfter: cert.validToIso,
        status: cert.validityStatus,
        daysRemaining: cert.daysRemaining,
      },
      subjectAltNames: cert.subjectAltNames,
      publicKey: {
        algorithm: cert.publicKeyAlgorithm,
        size: cert.publicKeySizeLabel,
      },
      signatureAlgorithm: cert.signatureAlgorithm,
      fingerprintSha256,
      derBytes: cert.derByteLength,
    },
    null,
    2,
  );
}
