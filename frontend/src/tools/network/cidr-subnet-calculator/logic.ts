/**
 * Pure IPv4 / CIDR subnet calculator & capped subnet splitter.
 * Uses unsigned 32-bit (`>>> 0`) and standard 53-bit safe integers so `/0` (4,294,967,296)
 * never overflows signed bitwise operations. No React, no DOM, never throws on user input.
 */

export const MAX_SPLIT_SUBNETS = 256;
export const DEFAULT_CIDR_INPUT = '192.168.1.10/24';

export type Ipv4Class = 'A' | 'B' | 'C' | 'D (Multicast)' | 'E (Reserved)';

export interface SubnetCalculation {
  inputIp: string;
  prefix: number;
  cidrNotation: string;
  networkAddress: string;
  broadcastAddress: string;
  firstUsableHost: string;
  lastUsableHost: string;
  subnetMask: string;
  wildcardMask: string;
  totalAddresses: number;
  usableHosts: number;
  ipClass: Ipv4Class;
  scope: string;
  isPrivate: boolean;
  binaryDottedIp: string;
  binaryDottedMask: string;
  binaryRaw32: string;
  note: string | null;
  networkUint32: number;
}

export interface SubnetResult {
  data: SubnetCalculation | null;
  error: string | null;
}

export interface SplitSubnetRow {
  index: number;
  cidr: string;
  network: string;
  firstUsable: string;
  lastUsable: string;
  broadcast: string;
  usableHosts: number;
}

export interface SubnetSplitResult {
  rows: SplitSubnetRow[];
  totalSubnets: number;
  truncated: boolean;
  error: string | null;
}

export function uint32ToIpv4(u32: number): string {
  const v = u32 >>> 0;
  return `${(v >>> 24) & 0xff}.${(v >>> 16) & 0xff}.${(v >>> 8) & 0xff}.${v & 0xff}`;
}

export function uint32ToBinary32(u32: number): string {
  return (u32 >>> 0).toString(2).padStart(32, '0');
}

export function uint32ToDottedBinary(u32: number): string {
  const b = uint32ToBinary32(u32);
  return `${b.slice(0, 8)}.${b.slice(8, 16)}.${b.slice(16, 24)}.${b.slice(24, 32)}`;
}

export function prefixToMaskUint32(prefix: number): number {
  if (prefix <= 0) return 0;
  if (prefix >= 32) return 0xffffffff >>> 0;
  return (~0 << (32 - prefix)) >>> 0;
}

export function parseIpv4ToUint32(raw: string): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: null, error: 'Enter an IPv4 address (e.g. 192.168.1.10).' };
  }
  const parts = trimmed.split('.');
  if (parts.length !== 4) {
    return {
      value: null,
      error: `Invalid IPv4 address "${trimmed}": expected 4 dot-separated octets.`,
    };
  }

  let acc = 0;
  for (let i = 0; i < 4; i += 1) {
    const part = parts[i] ?? '';
    if (!/^\d{1,3}$/.test(part)) {
      return {
        value: null,
        error: `Octet ${i + 1} ("${part}") must contain 1–3 digits.`,
      };
    }
    if (part.length > 1 && part.startsWith('0')) {
      return {
        value: null,
        error: `Octet ${i + 1} ("${part}") has a leading zero, which is ambiguous as octal.`,
      };
    }
    const num = Number(part);
    if (num < 0 || num > 255) {
      return {
        value: null,
        error: `Octet ${i + 1} ("${part}") must be between 0 and 255.`,
      };
    }
    acc = ((acc << 8) | num) >>> 0;
  }

  return { value: acc, error: null };
}

/** Converts a contiguous dotted subnet mask (e.g. `255.255.255.0`) to prefix `0..32`. */
export function netmaskToPrefix(rawMask: string): { prefix: number | null; error: string | null } {
  const parsed = parseIpv4ToUint32(rawMask);
  if (parsed.value === null) {
    return { prefix: null, error: parsed.error };
  }
  const mask = parsed.value;
  if (mask === 0) return { prefix: 0, error: null };

  const bin = uint32ToBinary32(mask);
  if (!/^1*0*$/.test(bin)) {
    return {
      prefix: null,
      error: `Subnet mask "${rawMask.trim()}" is not a contiguous CIDR mask.`,
    };
  }
  const firstZero = bin.indexOf('0');
  return { prefix: firstZero === -1 ? 32 : firstZero, error: null };
}

export function classifyIpv4Class(u32: number): Ipv4Class {
  const first = (u32 >>> 24) & 0xff;
  if (first < 128) return 'A';
  if (first < 192) return 'B';
  if (first < 224) return 'C';
  if (first < 240) return 'D (Multicast)';
  return 'E (Reserved)';
}

export function classifyIpv4Scope(u32: number): { scope: string; isPrivate: boolean } {
  const o1 = (u32 >>> 24) & 0xff;
  const o2 = (u32 >>> 16) & 0xff;
  const o3 = (u32 >>> 8) & 0xff;

  if (u32 === 0xffffffff) return { scope: 'Limited Broadcast (255.255.255.255)', isPrivate: false };
  if (o1 === 0) return { scope: 'This Network (0.0.0.0/8, RFC 1122)', isPrivate: false };
  if (o1 === 10) return { scope: 'Private (10.0.0.0/8, RFC 1918)', isPrivate: true };
  if (o1 === 172 && o2 >= 16 && o2 <= 31) {
    return { scope: 'Private (172.16.0.0/12, RFC 1918)', isPrivate: true };
  }
  if (o1 === 192 && o2 === 168) {
    return { scope: 'Private (192.168.0.0/16, RFC 1918)', isPrivate: true };
  }
  if (o1 === 127) return { scope: 'Loopback (127.0.0.0/8, RFC 1122)', isPrivate: false };
  if (o1 === 169 && o2 === 254) {
    return { scope: 'Link-Local / APIPA (169.254.0.0/16, RFC 3927)', isPrivate: false };
  }
  if (o1 === 100 && o2 >= 64 && o2 <= 127) {
    return { scope: 'Carrier-Grade NAT (100.64.0.0/10, RFC 6598)', isPrivate: true };
  }
  if (
    (o1 === 192 && o2 === 0 && o3 === 2) ||
    (o1 === 198 && o2 === 51 && o3 === 100) ||
    (o1 === 203 && o2 === 0 && o3 === 113)
  ) {
    return { scope: 'Documentation / TEST-NET (RFC 5737)', isPrivate: false };
  }
  if (o1 === 198 && (o2 === 18 || o2 === 19)) {
    return { scope: 'Benchmarking (198.18.0.0/15, RFC 2544)', isPrivate: false };
  }
  if (o1 >= 224 && o1 <= 239) {
    return { scope: 'Multicast (224.0.0.0/4, RFC 5771)', isPrivate: false };
  }
  if (o1 >= 240) {
    return { scope: 'Reserved Future Use (240.0.0.0/4)', isPrivate: false };
  }
  return { scope: 'Public (Globally Routable)', isPrivate: false };
}

function buildSubnetRowStats(networkU32: number, prefix: number): {
  network: string;
  broadcast: string;
  firstUsable: string;
  lastUsable: string;
  totalAddresses: number;
  usableHosts: number;
  note: string | null;
} {
  const maskU32 = prefixToMaskUint32(prefix);
  const wildcardU32 = (~maskU32) >>> 0;
  const netU32 = (networkU32 & maskU32) >>> 0;
  const bcastU32 = (netU32 | wildcardU32) >>> 0;
  const totalAddresses = 2 ** (32 - prefix);

  if (prefix === 32) {
    const host = uint32ToIpv4(netU32);
    return {
      network: host,
      broadcast: 'N/A (/32 single host)',
      firstUsable: host,
      lastUsable: host,
      totalAddresses: 1,
      usableHosts: 1,
      note: 'Single-host route (/32): 1 usable host address, no separate broadcast.',
    };
  }

  if (prefix === 31) {
    const first = uint32ToIpv4(netU32);
    const second = uint32ToIpv4(bcastU32);
    return {
      network: first,
      broadcast: 'N/A (RFC 3021 /31)',
      firstUsable: first,
      lastUsable: second,
      totalAddresses: 2,
      usableHosts: 2,
      note: 'RFC 3021 point-to-point link (/31): both addresses are usable endpoints.',
    };
  }

  return {
    network: uint32ToIpv4(netU32),
    broadcast: uint32ToIpv4(bcastU32),
    firstUsable: uint32ToIpv4((netU32 + 1) >>> 0),
    lastUsable: uint32ToIpv4((bcastU32 - 1) >>> 0),
    totalAddresses,
    usableHosts: totalAddresses - 2,
    note: null,
  };
}

/**
 * Parses `ip/prefix`, `ip/netmask`, or standalone `ip` (using `fallbackPrefix`) and returns
 * full subnet details. Returns `{ data: null, error: null }` on empty input.
 */
export function calculateIpv4Subnet(
  rawInput: string,
  fallbackPrefix = 24,
): SubnetResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { data: null, error: null };
  }

  let ipPart = trimmed;
  let prefix = fallbackPrefix;

  if (trimmed.includes('/')) {
    const slashParts = trimmed.split('/');
    if (slashParts.length !== 2 || !slashParts[1]?.trim()) {
      return {
        data: null,
        error: 'Expected format "192.168.1.10/24" or "192.168.1.10/255.255.255.0".',
      };
    }
    ipPart = slashParts[0] ?? '';
    const suffix = slashParts[1].trim();
    if (suffix.includes('.')) {
      const maskRes = netmaskToPrefix(suffix);
      if (maskRes.prefix === null) {
        return { data: null, error: maskRes.error };
      }
      prefix = maskRes.prefix;
    } else {
      if (!/^\d{1,2}$/.test(suffix)) {
        return { data: null, error: `Invalid CIDR prefix "/${suffix}". Must be 0–32.` };
      }
      const p = Number(suffix);
      if (p < 0 || p > 32) {
        return { data: null, error: `CIDR prefix "/${p}" is out of range (must be 0–32).` };
      }
      prefix = p;
    }
  } else if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return { data: null, error: 'Prefix length must be an integer between 0 and 32.' };
  }

  const ipParsed = parseIpv4ToUint32(ipPart);
  if (ipParsed.value === null) {
    return { data: null, error: ipParsed.error };
  }

  const ipU32 = ipParsed.value;
  const maskU32 = prefixToMaskUint32(prefix);
  const wildcardU32 = (~maskU32) >>> 0;
  const netU32 = (ipU32 & maskU32) >>> 0;

  const stats = buildSubnetRowStats(netU32, prefix);
  const { scope, isPrivate } = classifyIpv4Scope(netU32);
  const cleanIp = uint32ToIpv4(ipU32);

  return {
    data: {
      inputIp: cleanIp,
      prefix,
      cidrNotation: `${stats.network}/${prefix}`,
      networkAddress: stats.network,
      broadcastAddress: stats.broadcast,
      firstUsableHost: stats.firstUsable,
      lastUsableHost: stats.lastUsable,
      subnetMask: uint32ToIpv4(maskU32),
      wildcardMask: uint32ToIpv4(wildcardU32),
      totalAddresses: stats.totalAddresses,
      usableHosts: stats.usableHosts,
      ipClass: classifyIpv4Class(ipU32),
      scope,
      isPrivate,
      binaryDottedIp: uint32ToDottedBinary(ipU32),
      binaryDottedMask: uint32ToDottedBinary(maskU32),
      binaryRaw32: uint32ToBinary32(ipU32),
      note: stats.note,
      networkUint32: netU32,
    },
    error: null,
  };
}

/** Splits `networkUint32/currentPrefix` into smaller `/targetPrefix` subnets, capped at `maxRows`. */
export function splitIpv4Subnet(
  networkUint32: number,
  currentPrefix: number,
  targetPrefix: number,
  maxRows = MAX_SPLIT_SUBNETS,
): SubnetSplitResult {
  if (
    !Number.isInteger(currentPrefix) ||
    !Number.isInteger(targetPrefix) ||
    currentPrefix < 0 ||
    currentPrefix >= 32
  ) {
    return {
      rows: [],
      totalSubnets: 0,
      truncated: false,
      error: 'A /32 host route cannot be split into smaller subnets.',
    };
  }
  if (targetPrefix <= currentPrefix || targetPrefix > 32) {
    return {
      rows: [],
      totalSubnets: 0,
      truncated: false,
      error: `Target prefix must be between /${currentPrefix + 1} and /32.`,
    };
  }

  const totalSubnets = 2 ** (targetPrefix - currentPrefix);
  const blockSize = 2 ** (32 - targetPrefix);
  const countToGenerate = Math.min(totalSubnets, Math.max(1, maxRows));
  const baseMask = prefixToMaskUint32(currentPrefix);
  const baseNet = (networkUint32 & baseMask) >>> 0;

  const rows: SplitSubnetRow[] = [];
  for (let i = 0; i < countToGenerate; i += 1) {
    const subNetU32 = (baseNet + i * blockSize) >>> 0;
    const stats = buildSubnetRowStats(subNetU32, targetPrefix);
    rows.push({
      index: i + 1,
      cidr: `${stats.network}/${targetPrefix}`,
      network: stats.network,
      firstUsable: stats.firstUsable,
      lastUsable: stats.lastUsable,
      broadcast: stats.broadcast,
      usableHosts: stats.usableHosts,
    });
  }

  return {
    rows,
    totalSubnets,
    truncated: totalSubnets > countToGenerate,
    error: null,
  };
}

export function formatSplitSubnetsCsv(rows: readonly SplitSubnetRow[]): string {
  const header = 'Index,CIDR,Network,First Usable,Last Usable,Broadcast,Usable Hosts';
  const lines = rows.map(
    (r) =>
      `${r.index},${r.cidr},${r.network},${r.firstUsable},${r.lastUsable},"${r.broadcast}",${r.usableHosts}`,
  );
  return [header, ...lines].join('\n');
}
