import { describe, expect, it } from 'vitest';
import { isPublicAddress, parseIPv6, redactUrl, type Resolver, validatePublicHttpUrl } from './net-guard';

const resolverFor =
  (map: Record<string, string[]>): Resolver =>
  async (hostname) => {
    const addresses = map[hostname];
    if (!addresses) throw new Error('ENOTFOUND');
    return addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  };

const publicResolver = resolverFor({
  'www.youtube.com': ['142.250.72.14', '2607:f8b0:4005:80b::200e'],
  'vimeo.com': ['162.159.128.61'],
  'rebind.example.org': ['93.184.216.34', '10.0.0.5'],
  'internal-only.example.org': ['192.168.1.20'],
  'metadata.example.org': ['169.254.169.254'],
  'v6-loop.example.org': ['::1'],
  'mapped.example.org': ['::ffff:127.0.0.1'],
});

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '127.255.255.254',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '172.17.0.1', // docker bridge gateway
    '192.168.0.10',
    '169.254.169.254', // cloud metadata
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '198.18.0.1',
    '::',
    '::1',
    'fe80::1',
    'fe80::1%eth0',
    'fc00::1',
    'fd12:3456:789a::1',
    'ff02::1',
    '::ffff:127.0.0.1', // IPv4-mapped loopback
    '::ffff:7f00:1', // same, hex form
    '::ffff:10.0.0.1',
    '::ffff:169.254.169.254',
    '64:ff9b::a00:1', // NAT64 → 10.0.0.1
    '2002:7f00:1::', // 6to4 → 127.0.0.1
    '2001:0:4136:e378::1', // Teredo
    '2001:db8::1',
    '::127.0.0.1', // IPv4-compatible
    'not-an-ip',
  ])('blocks %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(['142.250.72.14', '1.1.1.1', '8.8.8.8', '2607:f8b0:4005:80b::200e', '2606:4700:4700::1111', '::ffff:8.8.8.8', '64:ff9b::808:808'])(
    'allows public %s',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it('parses compressed and dotted IPv6 forms', () => {
    expect(Array.from(parseIPv6('::ffff:1.2.3.4') ?? [])).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 1, 2, 3, 4]);
    expect(parseIPv6('1::2::3')).toBeNull();
    expect(parseIPv6('1:2:3:4:5:6:7:8:9')).toBeNull();
  });
});

describe('validatePublicHttpUrl', () => {
  it('accepts public http(s) URLs and drops the fragment', async () => {
    const url = await validatePublicHttpUrl('https://www.youtube.com/watch?v=abc#t=10', publicResolver);
    expect(url.href).toBe('https://www.youtube.com/watch?v=abc');
  });

  it.each([
    ['ftp://vimeo.com/1', 'INVALID_URL'],
    ['file:///etc/passwd', 'INVALID_URL'],
    ['javascript:alert(1)', 'INVALID_URL'],
    ['not a url', 'INVALID_URL'],
    ['https://user:pass@vimeo.com/1', 'INVALID_URL'],
    ['https://vimeo.com:8443/1', 'INVALID_URL'],
    ['http://localhost/', 'PRIVATE_URL_NOT_ALLOWED'],
    ['http://LOCALHOST./', 'PRIVATE_URL_NOT_ALLOWED'],
    ['http://127.0.0.1/', 'PRIVATE_URL_NOT_ALLOWED'],
    ['http://2130706433/', 'PRIVATE_URL_NOT_ALLOWED'], // decimal 127.0.0.1
    ['http://0x7f000001/', 'PRIVATE_URL_NOT_ALLOWED'], // hex
    ['http://0177.0.0.1/', 'PRIVATE_URL_NOT_ALLOWED'], // octal
    ['http://127.1/', 'PRIVATE_URL_NOT_ALLOWED'], // short form
    ['http://[::1]/', 'PRIVATE_URL_NOT_ALLOWED'],
    ['http://[::ffff:127.0.0.1]/', 'PRIVATE_URL_NOT_ALLOWED'],
    ['http://[fd00::1]/', 'PRIVATE_URL_NOT_ALLOWED'],
    ['http://169.254.169.254/latest/meta-data/', 'PRIVATE_URL_NOT_ALLOWED'],
    ['http://backend:3000/api', 'INVALID_URL'], // non-default port is rejected first
    ['http://redis/', 'PRIVATE_URL_NOT_ALLOWED'], // single-label internal name
    ['http://host.docker.internal/', 'PRIVATE_URL_NOT_ALLOWED'],
    ['http://printer.local/', 'PRIVATE_URL_NOT_ALLOWED'],
    ['https://internal-only.example.org/x', 'PRIVATE_URL_NOT_ALLOWED'],
    ['https://metadata.example.org/x', 'PRIVATE_URL_NOT_ALLOWED'],
    ['https://v6-loop.example.org/x', 'PRIVATE_URL_NOT_ALLOWED'],
    ['https://mapped.example.org/x', 'PRIVATE_URL_NOT_ALLOWED'],
    ['https://rebind.example.org/x', 'PRIVATE_URL_NOT_ALLOWED'], // mixed public/private answer
    ['https://does-not-resolve.example.org/x', 'INVALID_URL'],
  ])('rejects %s with %s', async (raw, code) => {
    await expect(validatePublicHttpUrl(raw, publicResolver)).rejects.toMatchObject({ code });
  });

  it('redacts query strings for logs', () => {
    expect(redactUrl('https://cdn.example.com/v.mp4?token=secret&sig=1')).toBe('https://cdn.example.com/v.mp4?…');
    expect(redactUrl('nope')).toBe('[invalid-url]');
  });
});
