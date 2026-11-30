import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP, isIPv4 } from 'node:net';

/**
 * SSRF guard: decides whether an IP or URL may be fetched by server-side tools.
 * Only public unicast addresses are allowed. IPv6 forms that embed an IPv4 address
 * (IPv4-mapped, IPv4-compatible, NAT64, 6to4) are unwrapped and judged by the embedded IPv4.
 */

const BLOCKED_V4: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // RFC 1918
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local + cloud metadata (169.254.169.254)
  ['172.16.0.0', 12], // RFC 1918 (includes Docker bridge networks)
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.88.99.0', 24], // 6to4 relay anycast
  ['192.168.0.0', 16], // RFC 1918
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved + broadcast
];

const BLOCKED_V6: readonly (readonly [string, number])[] = [
  ['64:ff9b:1::', 48], // local-use NAT64
  ['100::', 64], // discard-only
  ['2001::', 23], // IETF protocol assignments (includes Teredo 2001::/32)
  ['2001:db8::', 32], // documentation
  ['3fff::', 20], // documentation
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // deprecated site-local
  ['ff00::', 8], // multicast
];

const blockList = new BlockList();
for (const [net, prefix] of BLOCKED_V4) blockList.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of BLOCKED_V6) blockList.addSubnet(net, prefix, 'ipv6');

const globalUnicastV6 = new BlockList();
globalUnicastV6.addSubnet('2000::', 3, 'ipv6');

/** Expands an IPv6 literal (optionally with an IPv4 tail or zone id) into 16 bytes. */
export function parseIPv6(address: string): Uint8Array | null {
  const input = address.replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  if (isIP(input) !== 6) return null;

  // Rewrite a dotted IPv4 tail (`::ffff:127.0.0.1`) as two hex groups (`::ffff:7f00:1`).
  let text = input;
  const lastColon = text.lastIndexOf(':');
  const maybeV4 = text.slice(lastColon + 1);
  if (isIPv4(maybeV4)) {
    const [a = 0, b = 0, c = 0, d = 0] = maybeV4.split('.').map(Number);
    text = `${text.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string | undefined) => (part ? part.split(':') : []);
  const left = toGroups(halves[0]);
  const right = toGroups(halves[1]);
  let groups: string[];
  if (halves.length === 2) {
    const fill = 8 - left.length - right.length;
    if (fill < 1) return null;
    groups = [...left, ...Array.from({ length: fill }, () => '0'), ...right];
  } else {
    groups = left;
  }
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  const words = groups.map((g) => Number.parseInt(g, 16));

  const bytes = new Uint8Array(16);
  words.forEach((word, i) => {
    bytes[i * 2] = word >> 8;
    bytes[i * 2 + 1] = word & 0xff;
  });
  return bytes;
}

function v4FromBytes(bytes: Uint8Array, offset: number): string {
  return `${bytes[offset]}.${bytes[offset + 1]}.${bytes[offset + 2]}.${bytes[offset + 3]}`;
}

function bytesToV6(bytes: Uint8Array): string {
  const words: string[] = [];
  for (let i = 0; i < 16; i += 2) words.push((((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0)).toString(16));
  return words.join(':');
}

/** Returns the IPv4 address embedded in an IPv6 address (mapped, compatible, NAT64, 6to4), if any. */
export function embeddedIPv4(bytes: Uint8Array): string | null {
  const allZero = (from: number, to: number) => bytes.slice(from, to).every((b) => b === 0);
  // ::ffff:a.b.c.d (IPv4-mapped)
  if (allZero(0, 10) && bytes[10] === 0xff && bytes[11] === 0xff) return v4FromBytes(bytes, 12);
  // ::a.b.c.d (deprecated IPv4-compatible) — but not :: or ::1, handled as v6
  if (allZero(0, 12) && !(allZero(12, 15) && (bytes[15] === 0 || bytes[15] === 1))) return v4FromBytes(bytes, 12);
  // 64:ff9b::/96 (well-known NAT64 prefix)
  if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && allZero(4, 12)) {
    return v4FromBytes(bytes, 12);
  }
  // 2002::/16 (6to4)
  if (bytes[0] === 0x20 && bytes[1] === 0x02) return v4FromBytes(bytes, 2);
  return null;
}

/** True only for public unicast IPv4/IPv6 addresses that server-side tools may connect to. */
export function isPublicAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  const family = isIP(bare);
  if (family === 4) return !blockList.check(bare, 'ipv4');
  if (family !== 6) return false;

  const bytes = parseIPv6(bare);
  if (!bytes) return false;
  const v4 = embeddedIPv4(bytes);
  if (v4 !== null) return !blockList.check(v4, 'ipv4');

  const canonical = bytesToV6(bytes);
  if (!globalUnicastV6.check(canonical, 'ipv6')) return false; // ::, ::1, and everything outside 2000::/3
  return !blockList.check(canonical, 'ipv6');
}

export class UrlGuardError extends Error {
  readonly code: 'INVALID_URL' | 'PRIVATE_URL_NOT_ALLOWED';

  constructor(code: 'INVALID_URL' | 'PRIVATE_URL_NOT_ALLOWED', message: string) {
    super(message);
    this.name = 'UrlGuardError';
    this.code = code;
  }
}

export interface ResolvedAddress {
  address: string;
  family: number;
}

export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export const systemResolver: Resolver = (hostname) => dnsLookup(hostname, { all: true, verbatim: true });

const INTERNAL_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.intranet',
  '.lan',
  '.home',
  '.corp',
  '.private',
  '.home.arpa',
  '.arpa',
  '.test',
  '.invalid',
  '.example',
];

const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** Hostname checks that don't need DNS. Returns the normalized hostname (lowercase, no trailing dot). */
export function assertSafeHostname(rawHostname: string): string {
  const hostname = rawHostname.toLowerCase().replace(/\.$/, '');
  const bare = hostname.replace(/^\[|\]$/g, '');

  if (isIP(bare) !== 0) {
    if (!isPublicAddress(bare)) {
      throw new UrlGuardError('PRIVATE_URL_NOT_ALLOWED', 'URLs pointing to private or local addresses are not allowed.');
    }
    return bare;
  }

  if (hostname.length === 0 || hostname.length > 253) throw new UrlGuardError('INVALID_URL', 'The URL host is invalid.');
  if (hostname === 'localhost' || INTERNAL_SUFFIXES.some((s) => hostname.endsWith(s))) {
    throw new UrlGuardError('PRIVATE_URL_NOT_ALLOWED', 'URLs pointing to internal hosts are not allowed.');
  }
  const labels = hostname.split('.');
  // Single-label names (e.g. `backend`, `redis`, `metadata`) only resolve inside private networks.
  if (labels.length < 2) {
    throw new UrlGuardError('PRIVATE_URL_NOT_ALLOWED', 'URLs pointing to internal hosts are not allowed.');
  }
  if (!labels.every((label) => HOST_LABEL.test(label))) {
    throw new UrlGuardError('INVALID_URL', 'The URL host is invalid.');
  }
  return hostname;
}

/** Resolves a hostname and requires every address to be public. Returns the vetted addresses. */
export async function resolvePublicAddresses(hostname: string, resolver: Resolver = systemResolver): Promise<ResolvedAddress[]> {
  if (isIP(hostname) !== 0) {
    if (!isPublicAddress(hostname)) {
      throw new UrlGuardError('PRIVATE_URL_NOT_ALLOWED', 'URLs pointing to private or local addresses are not allowed.');
    }
    return [{ address: hostname, family: isIP(hostname) }];
  }
  let addresses: ResolvedAddress[];
  try {
    addresses = await resolver(hostname);
  } catch {
    throw new UrlGuardError('INVALID_URL', 'The URL host could not be resolved.');
  }
  if (addresses.length === 0) throw new UrlGuardError('INVALID_URL', 'The URL host could not be resolved.');
  // Reject if ANY record is private: a mixed answer is a classic DNS-rebinding setup.
  if (addresses.some((a) => !isPublicAddress(a.address))) {
    throw new UrlGuardError('PRIVATE_URL_NOT_ALLOWED', 'URLs resolving to private or local addresses are not allowed.');
  }
  return addresses;
}

/**
 * Validates and normalizes a user-supplied media URL: http(s) only, default ports only,
 * no embedded credentials, public hostname whose DNS answers are all public.
 * Note: this is the first layer only — the egress proxy re-checks every connection (redirects, CDNs).
 */
export async function validatePublicHttpUrl(raw: string, resolver: Resolver = systemResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new UrlGuardError('INVALID_URL', 'The URL is malformed.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UrlGuardError('INVALID_URL', 'Only http and https URLs are supported.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new UrlGuardError('INVALID_URL', 'URLs with embedded credentials are not allowed.');
  }
  if (url.port !== '' && url.port !== '80' && url.port !== '443') {
    throw new UrlGuardError('INVALID_URL', 'Only the default http/https ports are supported.');
  }
  const hostname = assertSafeHostname(url.hostname);
  await resolvePublicAddresses(hostname, resolver);
  url.hash = '';
  return url;
}

/** Strips query string and fragment for logging, so tokens in URLs never reach the logs. */
export function redactUrl(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.protocol}//${url.host}${url.pathname}${url.search ? '?…' : ''}`;
  } catch {
    return '[invalid-url]';
  }
}
