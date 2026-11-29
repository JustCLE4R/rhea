/**
 * Pure IPv6 validator, full 32-hex expander, strict RFC 5952 compressor, scope classifier,
 * and 128-bit BigInt subnet range calculator. No React, no DOM, never throws on user input.
 */

export const SAMPLE_IPV6 = '2001:0db8:0000:0000:0001:0000:0000:0001/64';

export interface Ipv6Analysis {
  expanded: string;
  compressed: string;
  cidrCompressed: string;
  prefix: number;
  scope: string;
  ipv4Mapped: string | null;
  zoneId: string | null;
  subnetStartCompressed: string;
  subnetStartExpanded: string;
  subnetEndCompressed: string;
  subnetEndExpanded: string;
  addressCountLabel: string;
  slash64BlocksLabel: string | null;
  binaryGroups: string[];
}

export interface Ipv6Result {
  data: Ipv6Analysis | null;
  error: string | null;
}

function parseDottedIpv4Words(quad: string): [number, number] | null {
  const parts = quad.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p) || (p.length > 1 && p.startsWith('0'))) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  const w1 = ((nums[0] ?? 0) << 8) | (nums[1] ?? 0);
  const w2 = ((nums[2] ?? 0) << 8) | (nums[3] ?? 0);
  return [w1, w2];
}

/** Parses an IPv6 address (including `::` and trailing IPv4 dotted-quad) into 8 × 16-bit integers. */
export function parseIpv6Groups(rawAddr: string): { groups: number[] | null; error: string | null } {
  const trimmed = rawAddr.trim();
  if (!trimmed) {
    return { groups: null, error: 'Enter an IPv6 address.' };
  }

  // Reject leading or trailing single colons like ":1" or "2001:db8:"
  if ((trimmed.startsWith(':') && !trimmed.startsWith('::')) || (trimmed.endsWith(':') && !trimmed.endsWith('::'))) {
    return {
      groups: null,
      error: `Invalid colon placement in "${trimmed}". Single leading or trailing ":" is not valid IPv6.`,
    };
  }
  if (trimmed.includes(':::')) {
    return {
      groups: null,
      error: 'Invalid ":::" sequence in IPv6 address.',
    };
  }

  const doubleColonParts = trimmed.split('::');
  if (doubleColonParts.length > 2) {
    return {
      groups: null,
      error: 'More than one "::" zero-compression marker found (only one "::" is allowed).',
    };
  }

  const parseSegmentList = (seg: string, allowTrailingIpv4: boolean): { words: number[] | null; error: string | null } => {
    if (seg === '') return { words: [], error: null };
    const tokens = seg.split(':');
    const words: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i] ?? '';
      const isLast = i === tokens.length - 1;
      if (isLast && allowTrailingIpv4 && tok.includes('.')) {
        const v4 = parseDottedIpv4Words(tok);
        if (!v4) {
          return { words: null, error: `Invalid embedded IPv4 address "${tok}".` };
        }
        words.push(v4[0], v4[1]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(tok)) {
          return {
            words: null,
            error: `Invalid 16-bit hex group "${tok}". Expected 1–4 hexadecimal digits.`,
          };
        }
        words.push(parseInt(tok, 16));
      }
    }
    return { words, error: null };
  };

  if (doubleColonParts.length === 1) {
    const parsed = parseSegmentList(doubleColonParts[0] ?? '', true);
    if (!parsed.words) return { groups: null, error: parsed.error };
    if (parsed.words.length !== 8) {
      return {
        groups: null,
        error: `Expected 8 16-bit groups (got ${parsed.words.length}). Use "::" to compress zero groups.`,
      };
    }
    return { groups: parsed.words, error: null };
  }

  const leftParsed = parseSegmentList(doubleColonParts[0] ?? '', false);
  if (!leftParsed.words) return { groups: null, error: leftParsed.error };
  const rightParsed = parseSegmentList(doubleColonParts[1] ?? '', true);
  if (!rightParsed.words) return { groups: null, error: rightParsed.error };

  const missingZeros = 8 - (leftParsed.words.length + rightParsed.words.length);
  if (missingZeros < 1) {
    return {
      groups: null,
      error: 'Too many 16-bit groups alongside "::" compression marker.',
    };
  }

  return {
    groups: [
      ...leftParsed.words,
      ...Array.from({ length: missingZeros }, () => 0),
      ...rightParsed.words,
    ],
    error: null,
  };
}

export function formatExpandedIpv6(groups: readonly number[]): string {
  return groups.map((g) => (g & 0xffff).toString(16).padStart(4, '0')).join(':');
}

/**
 * Formats 8 × 16-bit groups according to strict RFC 5952:
 * - Lowercase hex, leading zeros stripped per group
 * - Longest run of >= 2 consecutive 0 groups replaced with `::`
 * - Leftmost run wins ties; single `0` group is NEVER compressed to `::`
 */
export function formatCompressedIpv6(groups: readonly number[]): string {
  let bestStart = -1;
  let bestLen = 0;

  let curStart = -1;
  let curLen = 0;

  for (let i = 0; i < 8; i += 1) {
    if ((groups[i] ?? 0) === 0) {
      if (curStart === -1) {
        curStart = i;
        curLen = 1;
      } else {
        curLen += 1;
      }
      if (curLen >= 2 && curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  const shortHex = groups.map((g) => (g & 0xffff).toString(16));
  if (bestStart === -1) {
    return shortHex.join(':');
  }

  const before = shortHex.slice(0, bestStart).join(':');
  const after = shortHex.slice(bestStart + bestLen).join(':');
  return `${before}::${after}`;
}

export function groupsToBigInt(groups: readonly number[]): bigint {
  let acc = 0n;
  for (const g of groups) {
    acc = (acc << 16n) | BigInt(g & 0xffff);
  }
  return acc;
}

export function bigIntToGroups(value: bigint): number[] {
  const groups = Array.from({ length: 8 }, () => 0);
  let rem = value;
  for (let i = 7; i >= 0; i -= 1) {
    groups[i] = Number(rem & 0xffffn);
    rem >>= 16n;
  }
  return groups;
}

function formatBigIntWithCommas(val: bigint): string {
  const raw = val.toString(10);
  return raw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function classifyIpv6Scope(groups: readonly number[]): {
  scope: string;
  ipv4Mapped: string | null;
} {
  const g0 = groups[0] ?? 0;
  const g1 = groups[1] ?? 0;
  const isFirst5Zero =
    g0 === 0 &&
    g1 === 0 &&
    (groups[2] ?? 0) === 0 &&
    (groups[3] ?? 0) === 0 &&
    (groups[4] ?? 0) === 0;

  if (isFirst5Zero && (groups[5] ?? 0) === 0 && (groups[6] ?? 0) === 0) {
    if ((groups[7] ?? 0) === 0) return { scope: 'Unspecified Address (::/128)', ipv4Mapped: null };
    if ((groups[7] ?? 0) === 1) return { scope: 'Loopback Address (::1/128)', ipv4Mapped: null };
  }

  if (isFirst5Zero && (groups[5] ?? 0) === 0xffff) {
    const w6 = groups[6] ?? 0;
    const w7 = groups[7] ?? 0;
    const v4 = `${(w6 >>> 8) & 0xff}.${w6 & 0xff}.${(w7 >>> 8) & 0xff}.${w7 & 0xff}`;
    return { scope: 'IPv4-Mapped IPv6 (::ffff:0:0/96)', ipv4Mapped: v4 };
  }

  if ((g0 & 0xff00) === 0xff00) return { scope: 'Multicast (ff00::/8)', ipv4Mapped: null };
  if ((g0 & 0xffc0) === 0xfe80) {
    return { scope: 'Link-Local Unicast (fe80::/10)', ipv4Mapped: null };
  }
  if ((g0 & 0xfe00) === 0xfc00) {
    return { scope: 'Unique Local Address — ULA (fc00::/7, RFC 4193)', ipv4Mapped: null };
  }
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return { scope: 'Documentation Prefix (2001:db8::/32, RFC 3849)', ipv4Mapped: null };
  }
  if (g0 === 0x0064 && g1 === 0xff9b) {
    return { scope: 'NAT64 Well-Known Prefix (64:ff9b::/96, RFC 6052)', ipv4Mapped: null };
  }
  if ((g0 & 0xe000) === 0x2000) {
    return { scope: 'Global Unicast (2000::/3)', ipv4Mapped: null };
  }

  return { scope: 'Reserved / Special IETF Assignment', ipv4Mapped: null };
}

/** Parses and analyzes an IPv6 address + optional `/prefix`. Never throws. */
export function analyzeIpv6(rawInput: string, fallbackPrefix = 64): Ipv6Result {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { data: null, error: null };
  }

  let addrBody = trimmed;
  let prefix = fallbackPrefix;

  if (trimmed.includes('/')) {
    const parts = trimmed.split('/');
    if (parts.length !== 2 || !parts[1]?.trim()) {
      return { data: null, error: 'Expected IPv6/prefix format such as "2001:db8::1/64".' };
    }
    addrBody = parts[0] ?? '';
    const pStr = parts[1].trim();
    if (!/^\d{1,3}$/.test(pStr)) {
      return { data: null, error: `Invalid IPv6 prefix "/${pStr}". Must be 0–128.` };
    }
    const pNum = Number(pStr);
    if (pNum < 0 || pNum > 128) {
      return { data: null, error: `IPv6 prefix "/${pNum}" is out of range (must be 0–128).` };
    }
    prefix = pNum;
  } else if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) {
    return { data: null, error: 'Prefix length must be between 0 and 128.' };
  }

  // Strip optional link-local zone identifier e.g. fe80::1%eth0
  let zoneId: string | null = null;
  const pctIdx = addrBody.indexOf('%');
  if (pctIdx !== -1) {
    zoneId = addrBody.slice(pctIdx + 1).trim() || null;
    addrBody = addrBody.slice(0, pctIdx);
  }

  const parsed = parseIpv6Groups(addrBody);
  if (!parsed.groups) {
    return { data: null, error: parsed.error };
  }

  const groups = parsed.groups;
  const expanded = formatExpandedIpv6(groups);
  const compressed = formatCompressedIpv6(groups);
  const { scope, ipv4Mapped } = classifyIpv6Scope(groups);

  const full128Mask = (1n << 128n) - 1n;
  const hostBits = BigInt(128 - prefix);
  const hostMask = hostBits === 0n ? 0n : (1n << hostBits) - 1n;
  const netMask = full128Mask ^ hostMask;

  const ipBig = groupsToBigInt(groups);
  const startBig = ipBig & netMask;
  const endBig = startBig | hostMask;

  const startGroups = bigIntToGroups(startBig);
  const endGroups = bigIntToGroups(endBig);

  const countBig = 1n << hostBits;
  const addressCountLabel =
    hostBits <= 64n
      ? `${formatBigIntWithCommas(countBig)}${hostBits >= 16n ? ` (2^${hostBits.toString()})` : ''}`
      : `2^${hostBits.toString()} (${formatBigIntWithCommas(countBig)})`;

  const slash64BlocksLabel =
    prefix <= 64
      ? `${formatBigIntWithCommas(1n << BigInt(64 - prefix))} /64 network${prefix === 64 ? '' : 's'}`
      : null;

  return {
    data: {
      expanded,
      compressed,
      cidrCompressed: `${formatCompressedIpv6(startGroups)}/${prefix}`,
      prefix,
      scope,
      ipv4Mapped,
      zoneId,
      subnetStartCompressed: formatCompressedIpv6(startGroups),
      subnetStartExpanded: formatExpandedIpv6(startGroups),
      subnetEndCompressed: formatCompressedIpv6(endGroups),
      subnetEndExpanded: formatExpandedIpv6(endGroups),
      addressCountLabel,
      slash64BlocksLabel,
      binaryGroups: groups.map((g) => (g & 0xffff).toString(2).padStart(16, '0')),
    },
    error: null,
  };
}
