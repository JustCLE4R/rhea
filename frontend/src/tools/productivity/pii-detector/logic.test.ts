import { describe, expect, it } from 'vitest';
import {
  cardBrand,
  countByType,
  detectPii,
  isValidCard,
  isValidIban,
  isValidIpv4,
  isValidIpv6,
  isValidNik,
  isValidNino,
  isValidPhone,
  isValidSsn,
  luhnValid,
  type PiiType,
  redact,
  SAMPLE_TEXT,
  segment,
} from './logic';

const types = (text: string, enabled?: Set<PiiType>) => detectPii(text, enabled).map((m) => `${m.type}:${m.value}`);

describe('validators', () => {
  it('validates Luhn checksums and card brands', () => {
    expect(luhnValid('4111111111111111')).toBe(true);
    expect(luhnValid('4111111111111112')).toBe(false);
    expect(luhnValid('abc')).toBe(false);
    expect(cardBrand('4111111111111111')).toBe('Visa');
    expect(cardBrand('378282246310005')).toBe('American Express');
    expect(cardBrand('5555555555554444')).toBe('Mastercard');
    expect(isValidCard('4111 1111 1111 1111')).toBe(true);
    expect(isValidCard('0000 0000 0000 0000')).toBe(false); // Luhn-valid but no brand / repeated
    expect(isValidCard('1234 5678 9012 3456')).toBe(false);
  });

  it('validates IBANs with country length and mod-97', () => {
    expect(isValidIban('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(isValidIban('DE89370400440532013000')).toBe(true);
    expect(isValidIban('GB82 WEST 1234 5698 7654 33')).toBe(false); // checksum
    expect(isValidIban('DE8937040044053201300')).toBe(false); // length
    expect(isValidIban('XX82WEST12345698765432')).toBe(false); // unknown country
  });

  it('validates SSNs, NIKs, NINOs', () => {
    expect(isValidSsn('123-45-6789')).toBe(true);
    expect(['000-12-3456', '666-12-3456', '912-12-3456', '123-00-4567', '123-45-0000'].map(isValidSsn)).toEqual([false, false, false, false, false]);
    expect(isValidNik('3171014501900001')).toBe(true); // Jakarta, day 45 → woman born 05-01-1990
    expect(isValidNik('0071014501900001')).toBe(false); // province
    expect(isValidNik('3171013213900001')).toBe(false); // month 13
    expect(isValidNino('AB 12 34 56 C')).toBe(true);
    expect(isValidNino('QQ 12 34 56 C')).toBe(false); // Q is never issued (documentation-only prefix)
    expect(isValidNino('GB123456A')).toBe(false);
    expect(isValidNino('DQ123456A')).toBe(false); // D is not a valid first letter
  });

  it('validates IP addresses', () => {
    expect(isValidIpv4('203.0.113.42')).toBe(true);
    expect(isValidIpv4('256.1.1.1')).toBe(false);
    expect(isValidIpv4('01.2.3.4')).toBe(false);
    expect(isValidIpv6('2001:db8:85a3::8a2e:370:7334')).toBe(true);
    expect(isValidIpv6('::1')).toBe(true);
    expect(isValidIpv6('::ffff:192.0.2.1')).toBe(true);
    expect(isValidIpv6('1:2:3:4:5:6:7:8')).toBe(true);
    expect(isValidIpv6('1::2::3')).toBe(false);
    expect(isValidIpv6('12:30')).toBe(false);
  });

  it('requires phone numbers to look like phone numbers', () => {
    expect(isValidPhone('+1 (415) 555-0132')).toBe(true);
    expect(isValidPhone('+6281234567890')).toBe(true);
    expect(isValidPhone('0812-3456-7890')).toBe(true);
    expect(isValidPhone('123456789012')).toBe(false); // bare digit run
    expect(isValidPhone('555-0132')).toBe(false); // too short
  });
});

describe('detectPii', () => {
  it('returns nothing for empty input', () => {
    expect(detectPii('')).toEqual([]);
    expect(detectPii('   ')).toEqual([]);
  });

  it('finds every PII type in the sample and ignores non-personal numbers', () => {
    const found = types(SAMPLE_TEXT);
    expect(found).toEqual([
      'email:jane.doe@example.com',
      'email:j.doe+billing@mail.example.org',
      'phone:+1 (415) 555-0132',
      'phone:+62 812-3456-7890',
      'card:4111 1111 1111 1111',
      'card:5500-0000-0000-0004',
      'iban:GB82 WEST 1234 5698 7654 32',
      'iban:DE89370400440532013000',
      'ssn:123-45-6789',
      'nik:3171014501900001',
      'nino:AB 12 34 56 C',
      'ipv4:203.0.113.42',
      'ipv6:2001:db8:85a3::8a2e:370:7334',
    ]);
    expect(found.some((f) => f.includes('1234.56') || f.includes('1.2.3') || f.includes('2024-03-15'))).toBe(false);
  });

  it('respects enabled types', () => {
    expect(types(SAMPLE_TEXT, new Set(['email']))).toEqual(['email:jane.doe@example.com', 'email:j.doe+billing@mail.example.org']);
  });

  it('prefers the more specific type on overlaps (card over phone)', () => {
    expect(types('call 4111-1111-1111-1111')).toEqual(['card:4111-1111-1111-1111']);
  });

  it('handles Unicode text around matches', () => {
    const matches = detectPii('Kontak: 🎉 ana@contoh.co.id ✨');
    expect(matches).toHaveLength(1);
    expect(matches[0]?.value).toBe('ana@contoh.co.id');
  });
});

describe('redaction', () => {
  const text = 'Mail jane.doe@example.com or card 4111 1111 1111 1111 from 203.0.113.42.';
  const matches = detectPii(text);

  it('replaces with type labels', () => {
    expect(redact(text, matches, 'label')).toBe('Mail [EMAIL] or card [CARD] from [IPV4].');
  });

  it('masks every character but keeps separators', () => {
    expect(redact(text, matches, 'mask')).toBe('Mail ••••.•••@•••••••.••• or card •••• •••• •••• •••• from •••.•.•••.••.');
  });

  it('keeps a hint of the value (partial)', () => {
    expect(redact(text, matches, 'partial')).toBe('Mail j•••••••@example.com or card •••• •••• •••• 1111 from 203.0.•.•.');
  });

  it('segments text for highlighting', () => {
    const segments = segment(text, matches);
    expect(segments.map((s) => s.text).join('')).toBe(text);
    expect(segments.filter((s) => s.match).map((s) => s.match?.type)).toEqual(['email', 'card', 'ipv4']);
    expect(countByType(matches)).toEqual({ email: 1, card: 1, ipv4: 1 });
  });
});
