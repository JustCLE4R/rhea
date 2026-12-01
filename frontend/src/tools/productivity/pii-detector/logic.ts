/**
 * Pure, local PII detection and redaction. Candidates found by regex are confirmed with real
 * validation (Luhn for cards, ISO 13616 mod-97 for IBANs, structural rules for national IDs and IP
 * addresses) to keep false positives low. Nothing here touches the network or the DOM.
 */

export type PiiType = 'email' | 'phone' | 'card' | 'iban' | 'ssn' | 'nik' | 'nino' | 'ipv4' | 'ipv6';

export const PII_TYPES: readonly { value: PiiType; label: string; token: string }[] = [
  { value: 'email', label: 'Email addresses', token: 'EMAIL' },
  { value: 'phone', label: 'Phone numbers', token: 'PHONE' },
  { value: 'card', label: 'Payment card numbers', token: 'CARD' },
  { value: 'iban', label: 'IBANs', token: 'IBAN' },
  { value: 'ssn', label: 'US Social Security numbers', token: 'SSN' },
  { value: 'nik', label: 'Indonesian NIK', token: 'NIK' },
  { value: 'nino', label: 'UK National Insurance numbers', token: 'NINO' },
  { value: 'ipv4', label: 'IPv4 addresses', token: 'IPV4' },
  { value: 'ipv6', label: 'IPv6 addresses', token: 'IPV6' },
];

export type RedactionMode = 'label' | 'mask' | 'partial';

export interface PiiMatch {
  type: PiiType;
  start: number;
  end: number;
  value: string;
}

export const MAX_INPUT_LENGTH = 1_000_000;

/** Higher wins when two candidates overlap (more specific/validated types first). */
const PRIORITY: Readonly<Record<PiiType, number>> = { email: 9, iban: 8, card: 7, nik: 6, ssn: 5, nino: 5, ipv6: 4, ipv4: 3, phone: 1 };

const digitsOf = (value: string) => value.replace(/\D/g, '');

export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function cardBrand(digits: string): string | null {
  if (/^4\d{12}(\d{3}){0,2}$/.test(digits)) return 'Visa';
  if (/^(5[1-5]\d{14}|2(2[2-9][1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)\d{12})$/.test(digits)) return 'Mastercard';
  if (/^3[47]\d{13}$/.test(digits)) return 'American Express';
  if (/^(6011|65\d\d|64[4-9]\d)\d{12,15}$/.test(digits)) return 'Discover';
  if (/^35(2[89]|[3-8]\d)\d{12,15}$/.test(digits)) return 'JCB';
  if (/^3(0[0-5]|[68]\d)\d{11,16}$/.test(digits)) return 'Diners Club';
  if (/^62\d{14,17}$/.test(digits)) return 'UnionPay';
  return null;
}

export function isValidCard(value: string): boolean {
  const digits = digitsOf(value);
  return digits.length >= 13 && digits.length <= 19 && luhnValid(digits) && cardBrand(digits) !== null && !/^(\d)\1+$/.test(digits);
}

/** IBAN lengths per country (ISO 13616 registry, common countries). */
const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18,
  DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22,
  IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19,
  MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SE: 24, SI: 19, SK: 24,
  SM: 27, TN: 24, TR: 26, UA: 29, VG: 24, XK: 20,
};

export function isValidIban(value: string): boolean {
  const iban = value.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const expected = IBAN_LENGTHS[iban.slice(0, 2)];
  if (expected === undefined || iban.length !== expected) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of code) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export function isValidSsn(value: string): boolean {
  const match = /^(\d{3})-(\d{2})-(\d{4})$/.exec(value);
  if (!match) return false;
  const [, area = '', group = '', serial = ''] = match;
  return area !== '000' && area !== '666' && !area.startsWith('9') && group !== '00' && serial !== '0000';
}

/** Indonesian NIK: 16 digits = province(2) regency(2) district(2) DDMMYY (+40 on day for women) serial(4). */
export function isValidNik(value: string): boolean {
  if (!/^\d{16}$/.test(value)) return false;
  const province = Number(value.slice(0, 2));
  if (province < 11 || province > 94) return false;
  let day = Number(value.slice(6, 8));
  if (day > 40) day -= 40;
  const month = Number(value.slice(8, 10));
  return day >= 1 && day <= 31 && month >= 1 && month <= 12 && value.slice(12) !== '0000';
}

/** UK National Insurance number (HMRC format rules). */
export function isValidNino(value: string): boolean {
  const nino = value.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(nino)) return false;
  return !['BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ'].includes(nino.slice(0, 2));
}

export function isValidIpv4(value: string): boolean {
  const parts = value.split('.');
  return parts.length === 4 && parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255);
}

export function isValidIpv6(value: string): boolean {
  const address = value.split('%')[0] ?? '';
  if (!/^[0-9A-Fa-f:.]+$/.test(address) || !address.includes(':')) return false;
  let groups = address;
  let extra = 0;
  const lastColon = groups.lastIndexOf(':');
  const tail = groups.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (!isValidIpv4(tail)) return false;
    groups = `${groups.slice(0, lastColon)}:0:0`;
    extra = 0;
  }
  const halves = groups.split('::');
  if (halves.length > 2) return false;
  const parse = (part: string | undefined) => (part ? part.split(':') : []);
  const left = parse(halves[0]);
  const right = parse(halves[1]);
  if ([...left, ...right].some((g) => !/^[0-9A-Fa-f]{1,4}$/.test(g))) return false;
  const count = left.length + right.length + extra;
  return halves.length === 2 ? count <= 7 : count === 8;
}

export function isValidPhone(value: string): boolean {
  const digits = digitsOf(value);
  if (digits.length < 9 || digits.length > 15) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  // Plain digit runs without + or separators are too ambiguous (order numbers, IDs).
  return value.trim().startsWith('+') || /[\s().-]/.test(value.trim());
}

interface Detector {
  type: PiiType;
  regex: RegExp;
  validate: (value: string) => boolean;
}

const DETECTORS: readonly Detector[] = [
  { type: 'email', regex: /\b[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,24}\b/g, validate: (v) => !v.includes('..') },
  { type: 'iban', regex: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/gi, validate: isValidIban },
  { type: 'card', regex: /\b\d(?:[ -]?\d){12,18}\b/g, validate: isValidCard },
  { type: 'nik', regex: /\b\d{16}\b/g, validate: isValidNik },
  { type: 'ssn', regex: /\b\d{3}-\d{2}-\d{4}\b/g, validate: isValidSsn },
  { type: 'nino', regex: /\b[A-Za-z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-Da-d]\b/g, validate: isValidNino },
  { type: 'ipv6', regex: /(?<![\w:])(?:[0-9A-Fa-f]{0,4}:){2,7}(?:[0-9A-Fa-f]{0,4}|\d{1,3}(?:\.\d{1,3}){3})(?![\w:])/g, validate: isValidIpv6 },
  // Not preceded by a digit or "digit." and not followed by a digit or ".digit" (a sentence-ending "." is fine).
  { type: 'ipv4', regex: /(?<!\d|\d\.)(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/g, validate: isValidIpv4 },
  { type: 'phone', regex: /(?<![\w+])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,5}(?:[\s.-]\d{2,5}){1,4}(?![\w])/g, validate: isValidPhone },
];

export function detectPii(text: string, enabled: ReadonlySet<PiiType> = new Set(PII_TYPES.map((t) => t.value))): PiiMatch[] {
  if (text.trim() === '') return [];
  const input = text.length > MAX_INPUT_LENGTH ? text.slice(0, MAX_INPUT_LENGTH) : text;
  const candidates: PiiMatch[] = [];
  for (const detector of DETECTORS) {
    if (!enabled.has(detector.type)) continue;
    for (const match of input.matchAll(detector.regex)) {
      const value = match[0].trim();
      if (value === '' || !detector.validate(value)) continue;
      const start = (match.index ?? 0) + match[0].indexOf(value);
      candidates.push({ type: detector.type, start, end: start + value.length, value });
    }
  }
  candidates.sort((a, b) => PRIORITY[b.type] - PRIORITY[a.type] || b.end - b.start - (a.end - a.start));
  const accepted: PiiMatch[] = [];
  for (const candidate of candidates) {
    if (!accepted.some((m) => candidate.start < m.end && m.start < candidate.end)) accepted.push(candidate);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

function partial(match: PiiMatch): string {
  const { value, type } = match;
  if (type === 'email') {
    const [local = '', domain = ''] = value.split('@');
    return `${local.charAt(0)}${'•'.repeat(Math.max(1, local.length - 1))}@${domain}`;
  }
  if (type === 'ipv4') return value.replace(/\.\d{1,3}\.\d{1,3}$/, '.•.•');
  if (type === 'ipv6') return `${value.split(':').slice(0, 2).join(':')}:••••`;
  // Keep the last 4 alphanumerics, mask the rest but keep separators/format.
  let keep = 4;
  const chars = [...value];
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    const ch = chars[i] ?? '';
    if (/[A-Za-z0-9]/.test(ch)) {
      if (keep > 0) keep -= 1;
      else chars[i] = '•';
    }
  }
  return chars.join('');
}

export function redactValue(match: PiiMatch, mode: RedactionMode): string {
  if (mode === 'label') return `[${PII_TYPES.find((t) => t.value === match.type)?.token ?? 'PII'}]`;
  if (mode === 'mask') return match.value.replace(/[A-Za-z0-9]/g, '•');
  return partial(match);
}

export function redact(text: string, matches: readonly PiiMatch[], mode: RedactionMode): string {
  let out = '';
  let cursor = 0;
  for (const match of matches) {
    out += text.slice(cursor, match.start) + redactValue(match, mode);
    cursor = match.end;
  }
  return out + text.slice(cursor);
}

export interface Segment {
  text: string;
  match: PiiMatch | null;
}

/** Splits text into plain and matched segments for highlighting (rendered as text, never HTML). */
export function segment(text: string, matches: readonly PiiMatch[]): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start > cursor) segments.push({ text: text.slice(cursor, match.start), match: null });
    segments.push({ text: text.slice(match.start, match.end), match });
    cursor = match.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: null });
  return segments;
}

export function countByType(matches: readonly PiiMatch[]): Partial<Record<PiiType, number>> {
  const counts: Partial<Record<PiiType, number>> = {};
  for (const m of matches) counts[m.type] = (counts[m.type] ?? 0) + 1;
  return counts;
}

export const SAMPLE_TEXT = `Support ticket #48213 — customer details
Name: Jane Doe, email jane.doe@example.com, backup j.doe+billing@mail.example.org
Phone: +1 (415) 555-0132 or +62 812-3456-7890
Card on file: 4111 1111 1111 1111 (expires 09/29), alt 5500-0000-0000-0004
IBAN: GB82 WEST 1234 5698 7654 32 · DE89370400440532013000
SSN: 123-45-6789 · NIK: 3171014501900001 · NI number: AB 12 34 56 C
Last login from 203.0.113.42 and 2001:db8:85a3::8a2e:370:7334
Order total 1234.56, version 1.2.3 and invoice 2024-03-15 are not personal data.`;
