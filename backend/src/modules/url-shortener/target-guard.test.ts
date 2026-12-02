import { describe, expect, it } from 'vitest';
import type { Resolver } from '../../infra/net-guard';
import { ShortenerError } from './errors';
import { isSelfReference, validateShortLinkTarget } from './target-guard';

const SITE = ['tools.yudistira.dev'];

const resolver: Resolver = async (host) => {
  if (host === 'rebind.example.org') return [{ address: '10.0.0.5', family: 4 }];
  if (host === 'missing.example.org') throw new Error('ENOTFOUND');
  return [{ address: '93.184.216.34', family: 4 }];
};

async function codeOf(raw: string): Promise<string> {
  try {
    await validateShortLinkTarget(raw, SITE, resolver);
  } catch (err) {
    if (err instanceof ShortenerError) return err.code;
    throw err;
  }
  return 'OK';
}

describe('isSelfReference', () => {
  const url = (s: string) => new URL(s);
  it('flags /s/ paths on site hosts, including encoded and doubled slashes', () => {
    expect(isSelfReference(url('https://tools.yudistira.dev/s/abc'), SITE)).toBe(true);
    expect(isSelfReference(url('https://TOOLS.yudistira.dev./S/abc'), SITE)).toBe(true);
    expect(isSelfReference(url('https://tools.yudistira.dev/%73/abc'), SITE)).toBe(true);
    expect(isSelfReference(url('https://tools.yudistira.dev/%2573/abc'), SITE)).toBe(true);
    expect(isSelfReference(url('https://tools.yudistira.dev//s//abc'), SITE)).toBe(true);
    expect(isSelfReference(url('https://tools.yudistira.dev/s'), SITE)).toBe(true);
  });
  it('allows other paths on the site and /s/ on other hosts', () => {
    expect(isSelfReference(url('https://tools.yudistira.dev/tools/json-formatter'), SITE)).toBe(false);
    expect(isSelfReference(url('https://tools.yudistira.dev/sandbox/x'), SITE)).toBe(false);
    expect(isSelfReference(url('https://example.com/s/abc'), SITE)).toBe(false);
  });
});

describe('validateShortLinkTarget', () => {
  it('accepts public http(s) URLs and keeps the fragment', async () => {
    await expect(validateShortLinkTarget('  https://example.com/a?b=1#top ', SITE, resolver)).resolves.toBe('https://example.com/a?b=1#top');
    await expect(validateShortLinkTarget('http://example.com', SITE, resolver)).resolves.toBe('http://example.com/');
  });

  it('rejects non-http schemes', async () => {
    for (const raw of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'ftp://example.com/x', 'mailto:a@b.co']) {
      expect(await codeOf(raw)).toBe('INVALID_URL');
    }
  });

  it('rejects malformed, empty, overlong and credentialed URLs', async () => {
    expect(await codeOf('')).toBe('INVALID_URL');
    expect(await codeOf('example.com')).toBe('INVALID_URL');
    expect(await codeOf(`https://example.com/${'a'.repeat(2100)}`)).toBe('INVALID_URL');
    expect(await codeOf('https://user:pw@example.com/')).toBe('INVALID_URL');
    expect(await codeOf('https://missing.example.org/')).toBe('INVALID_URL');
  });

  it('rejects private, loopback and internal targets (SSRF guard)', async () => {
    for (const raw of ['http://127.0.0.1/', 'http://localhost:80/', 'http://10.1.2.3/', 'http://[::1]/', 'http://169.254.169.254/latest', 'http://backend/', 'https://rebind.example.org/']) {
      expect(await codeOf(raw)).toBe('PRIVATE_URL_NOT_ALLOWED');
    }
  });

  it('rejects redirect loops back to this site', async () => {
    expect(await codeOf('https://tools.yudistira.dev/s/abc12345')).toBe('SELF_REFERENCE_NOT_ALLOWED');
    expect(await codeOf('https://tools.yudistira.dev/%73/abc12345')).toBe('SELF_REFERENCE_NOT_ALLOWED');
    expect(await codeOf('https://tools.yudistira.dev/tools/url-shortener')).toBe('OK');
  });
});
