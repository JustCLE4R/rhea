import type { ShortLink } from '@rhea/shared';
import { describe, expect, it } from 'vitest';
import {
  aliasError,
  checkTargetUrl,
  describeExpiry,
  EXPIRY_OPTIONS,
  friendlyError,
  isSelfReference,
  looksPrivateHost,
  normalizeAlias,
  ownerTokenFile,
  ownerTokenFileName,
  parseShortCode,
  shortUrl,
} from './logic';

const SITE = ['tools.yudistira.dev', 'localhost:5173'];

describe('checkTargetUrl', () => {
  it('accepts http(s) links and normalizes them', () => {
    expect(checkTargetUrl('  https://example.com/a?b=1#c ', SITE)).toEqual({ ok: true, url: 'https://example.com/a?b=1#c' });
    expect(checkTargetUrl('http://Example.com', SITE)).toEqual({ ok: true, url: 'http://example.com/' });
    expect(checkTargetUrl('https://münchen.de/straße', SITE).ok).toBe(true);
  });

  it('rejects empty, malformed and overlong input', () => {
    expect(checkTargetUrl('', SITE)).toMatchObject({ ok: false, error: 'Enter the link to shorten.' });
    expect(checkTargetUrl('   ', SITE).ok).toBe(false);
    expect(checkTargetUrl('example.com', SITE)).toMatchObject({ ok: false, error: expect.stringContaining('scheme') });
    expect(checkTargetUrl(`https://example.com/${'x'.repeat(2050)}`, SITE)).toMatchObject({ ok: false, error: expect.stringContaining('2048') });
  });

  it('rejects non-http schemes', () => {
    for (const raw of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'ftp://example.com', 'mailto:a@b.co', 'blob:https://x/y']) {
      expect(checkTargetUrl(raw, SITE), raw).toMatchObject({ ok: false, error: 'Only http:// and https:// links can be shortened.' });
    }
  });

  it('rejects credentials and private hosts', () => {
    expect(checkTargetUrl('https://user:pass@example.com', SITE).ok).toBe(false);
    for (const raw of ['http://localhost:3000', 'http://127.0.0.1', 'http://10.0.0.1', 'http://192.168.1.1', 'http://172.20.0.4', 'http://169.254.169.254', 'http://[::1]/', 'http://router.local', 'http://backend']) {
      expect(checkTargetUrl(raw, SITE), raw).toMatchObject({ ok: false, error: expect.stringContaining('private') });
    }
  });

  it('rejects redirect loops to this site but allows its other pages', () => {
    expect(checkTargetUrl('https://tools.yudistira.dev/s/abc12345', SITE)).toMatchObject({ ok: false, error: expect.stringContaining('already a short link') });
    expect(checkTargetUrl('https://TOOLS.YUDISTIRA.DEV/S/abc', SITE).ok).toBe(false);
    expect(checkTargetUrl('https://tools.yudistira.dev/%73/abc', SITE).ok).toBe(false);
    expect(checkTargetUrl('https://tools.yudistira.dev/tools/json-formatter', SITE).ok).toBe(true);
    expect(checkTargetUrl('https://example.com/s/abc', SITE).ok).toBe(true);
  });
});

describe('isSelfReference', () => {
  it('handles doubled slashes, the bare prefix and trailing dots', () => {
    expect(isSelfReference(new URL('https://tools.yudistira.dev//s//x'), SITE)).toBe(true);
    expect(isSelfReference(new URL('https://tools.yudistira.dev/s'), SITE)).toBe(true);
    expect(isSelfReference(new URL('https://tools.yudistira.dev./s/x'), SITE)).toBe(true);
    expect(isSelfReference(new URL('https://tools.yudistira.dev/sandbox/x'), SITE)).toBe(false);
  });
});

describe('looksPrivateHost', () => {
  it('allows public names and IPs', () => {
    for (const host of ['example.com', '8.8.8.8', '[2606:4700::1111]', '172.32.0.1', 'fd.example.com']) expect(looksPrivateHost(host), host).toBe(false);
  });
  it('flags private ranges', () => {
    for (const host of ['0.0.0.0', '100.64.1.1', '224.0.0.1', '[fd00::1]', '[fe80::1]', '[::ffff:127.0.0.1]', 'printer.lan', 'x.home.arpa']) expect(looksPrivateHost(host), host).toBe(true);
  });
});

describe('aliases', () => {
  it('normalizes to lowercase', () => {
    expect(normalizeAlias('  My-Launch ')).toBe('my-launch');
  });
  it('accepts empty (random code) and valid aliases', () => {
    for (const alias of ['', '   ', 'abc', 'My-Launch-2026', 'a1b', 'x'.repeat(32)]) expect(aliasError(alias), alias).toBeNull();
  });
  it('explains each rule', () => {
    expect(aliasError('ab')).toBe('Use at least 3 characters.');
    expect(aliasError('x'.repeat(33))).toBe('Use at most 32 characters.');
    expect(aliasError('has space')).toBe('Use only letters, digits and hyphens.');
    expect(aliasError('under_score')).toBe('Use only letters, digits and hyphens.');
    expect(aliasError('émoji')).toBe('Use only letters, digits and hyphens.');
    expect(aliasError('-abc')).toBe('Start and end with a letter or digit.');
    expect(aliasError('abc-')).toBe('Start and end with a letter or digit.');
    expect(aliasError('a--b')).toBe('Avoid double hyphens.');
  });
});

describe('short URLs and codes', () => {
  it('builds the full short URL', () => {
    expect(shortUrl('https://tools.yudistira.dev', '/s/abc')).toBe('https://tools.yudistira.dev/s/abc');
    expect(shortUrl('http://localhost:5173/', '/s/abc')).toBe('http://localhost:5173/s/abc');
  });
  it('parses codes from URLs, paths and bare codes', () => {
    expect(parseShortCode('https://tools.yudistira.dev/s/AbC123')).toBe('abc123');
    expect(parseShortCode('https://tools.yudistira.dev/s/abc123/?x=1')).toBe('abc123');
    expect(parseShortCode('/s/my-link')).toBe('my-link');
    expect(parseShortCode('s/my-link')).toBe('my-link');
    expect(parseShortCode('  My-Link ')).toBe('my-link');
  });
  it('returns null for things that are not codes', () => {
    for (const input of ['', '   ', 'https://example.com/', 'https://tools.yudistira.dev/tools/x', 'a', 'bad code', '/s/']) expect(parseShortCode(input), input).toBeNull();
  });
});

describe('describeExpiry', () => {
  const now = new Date('2026-12-02T10:00:00.000Z');
  it('describes never, active and expired links', () => {
    expect(describeExpiry(null, now)).toEqual({ state: 'never', label: 'Never expires' });
    expect(describeExpiry('2026-12-02T11:00:00.000Z', now)).toEqual({ state: 'active', label: 'Expires in 1 hour' });
    expect(describeExpiry('2026-12-09T10:00:00.000Z', now)).toEqual({ state: 'active', label: 'Expires in 7 days' });
    expect(describeExpiry('2026-12-02T10:00:20.000Z', now)).toEqual({ state: 'active', label: 'Expires in under a minute' });
    expect(describeExpiry('2026-12-02T10:00:00.000Z', now).state).toBe('expired');
    expect(describeExpiry('2026-12-01T10:00:00.000Z', now)).toEqual({ state: 'expired', label: 'Expired yesterday' });
  });
  it('treats invalid dates as never', () => {
    expect(describeExpiry('not-a-date', now).state).toBe('never');
  });
  it('offers the server expiry options', () => {
    expect(EXPIRY_OPTIONS.map((o) => o.value)).toEqual(['never', '1h', '1d', '7d', '30d', '90d', '365d']);
  });
});

describe('owner token file', () => {
  const link: ShortLink = {
    code: 'abc12345',
    shortPath: '/s/abc12345',
    targetUrl: 'https://example.com/',
    createdAt: '2026-12-02T10:00:00.000Z',
    expiresAt: null,
    clickCount: 0,
    previewCount: 0,
    expired: false,
  };
  it('includes the link, destination and token', () => {
    const text = ownerTokenFile(link, 'https://tools.yudistira.dev/s/abc12345', 'tok_123');
    expect(text).toContain('Short link:  https://tools.yudistira.dev/s/abc12345');
    expect(text).toContain('Destination: https://example.com/');
    expect(text).toContain('Expires:     never');
    expect(text).toContain('Owner token: tok_123');
    expect(ownerTokenFileName('abc12345')).toBe('short-link-abc12345-owner-token.txt');
  });
});

describe('friendlyError', () => {
  it('maps network failures and access-gate responses to a sign-in hint', () => {
    expect(friendlyError(null).needsSignIn).toBe(true);
    expect(friendlyError({ type: 'about:blank', title: 'Forbidden', status: 403 })).toMatchObject({ needsSignIn: true });
  });
  it('maps known codes and falls back to the server detail', () => {
    expect(friendlyError({ type: 'about:blank', title: 'Not Found', status: 404, code: 'LINK_NOT_FOUND' }).message).toContain('No link matches');
    expect(friendlyError({ type: 'about:blank', title: 'Too Many', status: 429, code: 'RATE_LIMITED' }).message).toContain('Too many requests');
    expect(friendlyError({ type: 'about:blank', title: 'Conflict', status: 409, code: 'ALIAS_TAKEN', detail: 'This alias is already taken.' })).toEqual({
      message: 'This alias is already taken.',
      needsSignIn: false,
    });
    expect(friendlyError({ type: 'about:blank', title: 'Bad Request', status: 400 }).message).toBe('Bad Request');
  });
});
