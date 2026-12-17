import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Resolver } from './net-guard';
import { safeFetch, sniffImageType } from './safe-fetch';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

describe('safeFetch', () => {
  let server: http.Server;
  let port = 0;
  const hosts: string[] = [];

  // Fixture hostnames → loopback (only reachable through the test-only allow hook).
  const resolver: Resolver = async (host) => {
    if (host.endsWith('.fixture.org')) return [{ address: '127.0.0.1', family: 4 }];
    if (host === 'private.example.org') return [{ address: '10.1.2.3', family: 4 }];
    throw new Error('ENOTFOUND');
  };
  const allowLoopback = (address: string) => address === '127.0.0.1';
  const base = () => `http://img.fixture.org:${port}`;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hosts.push(req.headers.host ?? '');
      if (req.url === '/thumb.png') res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      else if (req.url === '/redirect') res.writeHead(302, { location: '/thumb.png' }).end();
      else if (req.url === '/redirect-private') res.writeHead(302, { location: 'http://private.example.org/x' }).end();
      else if (req.url === '/big') res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.alloc(5000));
      else if (req.url === '/loop') res.writeHead(302, { location: '/loop' }).end();
      else res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('fetches through the pinned address, keeping the original Host header', async () => {
    const result = await safeFetch(`${base()}/thumb.png`, { maxBytes: 1024, timeoutMs: 2000, resolver, isAllowedAddress: allowLoopback, allowedPorts: [port] });
    expect(result.body.equals(PNG)).toBe(true);
    expect(hosts.at(-1)).toBe(`img.fixture.org:${port}`);
  });

  it('follows and re-validates redirects', async () => {
    const result = await safeFetch(`${base()}/redirect`, { maxBytes: 1024, timeoutMs: 2000, resolver, isAllowedAddress: allowLoopback, allowedPorts: [port] });
    expect(result.body.equals(PNG)).toBe(true);
    await expect(
      safeFetch(`${base()}/redirect-private`, { maxBytes: 1024, timeoutMs: 2000, resolver, isAllowedAddress: allowLoopback, allowedPorts: [port] }),
    ).rejects.toMatchObject({ reason: 'blocked' });
    await expect(safeFetch(`${base()}/loop`, { maxBytes: 1024, timeoutMs: 2000, resolver, isAllowedAddress: allowLoopback, allowedPorts: [port], maxRedirects: 2 })).rejects.toMatchObject({
      reason: 'http',
    });
  });

  it('enforces the size cap', async () => {
    await expect(safeFetch(`${base()}/big`, { maxBytes: 1000, timeoutMs: 2000, resolver, isAllowedAddress: allowLoopback, allowedPorts: [port] })).rejects.toMatchObject({
      reason: 'too-large',
    });
  });

  it('rejects non-200 responses', async () => {
    await expect(safeFetch(`${base()}/missing`, { maxBytes: 1000, timeoutMs: 2000, resolver, isAllowedAddress: allowLoopback, allowedPorts: [port] })).rejects.toMatchObject({
      reason: 'http',
    });
  });

  it.each([
    'http://127.0.0.1/thumb.png',
    'http://[::1]/x',
    'http://169.254.169.254/latest/meta-data/',
    'http://private.example.org/x',
    'http://localhost/x',
    'file:///etc/passwd',
    'http://user:pw@img.example.org/x',
    'http://img.example.org:8080/x',
  ])('blocks %s with the default (public-only) policy', async (url) => {
    await expect(safeFetch(url, { maxBytes: 1000, timeoutMs: 2000, resolver })).rejects.toMatchObject({ reason: 'blocked' });
  });

  it('sniffs image signatures and rejects non-images', () => {
    expect(sniffImageType(PNG)).toBe('image/png');
    expect(sniffImageType(JPEG)).toBe('image/jpeg');
    expect(sniffImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(Buffer.from('GIF89a......'))).toBe('image/gif');
    expect(sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImageType(Buffer.from('<html>'))).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
  });
});

describe('safeFetch (Batch 4.8 additions)', () => {
  let server: http.Server;
  let port = 0;
  const seen: { url: string; ua: string; accept: string; cookie: string | undefined; referer: string | undefined }[] = [];

  const resolver: Resolver = async (host) => {
    if (host.endsWith('.fixture.org') && host !== 'private.fixture.org') return [{ address: '127.0.0.1', family: 4 }];
    if (host === 'private.fixture.org') return [{ address: '10.1.2.3', family: 4 }];
    throw new Error('ENOTFOUND');
  };
  const allowLoopback = (address: string) => address === '127.0.0.1';
  const base = () => `http://a.fixture.org:${port}`;
  const opts = (extra: Partial<Parameters<typeof safeFetch>[1]> = {}) => ({ maxBytes: 4096, timeoutMs: 1000, resolver, isAllowedAddress: allowLoopback, allowedPorts: [port], ...extra });

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seen.push({ url: req.url ?? '', ua: String(req.headers['user-agent']), accept: String(req.headers.accept), cookie: req.headers.cookie, referer: req.headers.referer });
      const url = req.url ?? '';
      if (url === '/page') res.writeHead(200, { 'content-type': 'text/html', 'content-disposition': 'inline' }).end('<html>ok</html>');
      else if (url === '/r1') res.writeHead(302, { location: '/r2' }).end();
      else if (url === '/r2') res.writeHead(301, { location: `http://b.fixture.org:${port}/page` }).end();
      else if (url === '/long') res.writeHead(200, { 'content-type': 'text/html' }).end('x'.repeat(10_000));
      else if (url === '/long-chunked') {
        res.writeHead(200, { 'content-type': 'text/html' });
        const timer = setInterval(() => res.write('y'.repeat(1000)), 5);
        res.on('close', () => clearInterval(timer));
      } else if (url === '/zip') res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename=a.zip' }).end('PK'.repeat(5000));
      else if (url === '/drip') {
        res.writeHead(200, { 'content-type': 'text/html' });
        const timer = setInterval(() => res.write('z'), 40);
        res.on('close', () => clearInterval(timer));
      } else if (url === '/to-private') res.writeHead(302, { location: `http://private.fixture.org:${port}/x` }).end();
      else if (url === '/to-port') res.writeHead(302, { location: 'http://a.fixture.org:8080/x' }).end();
      else if (url === '/to-creds') res.writeHead(302, { location: `http://u:p@a.fixture.org:${port}/x` }).end();
      else if (url === '/chain') res.writeHead(302, { location: '/chain' }).end();
      else res.writeHead(404, { 'content-type': 'text/html' }).end('nope');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('reports the final URL, an empty chain without redirects, and the response headers', async () => {
    const result = await safeFetch(`${base()}/page`, opts());
    expect(result).toMatchObject({ finalUrl: `${base()}/page`, redirects: [], truncated: false, bodySkipped: false, contentType: 'text/html', contentDisposition: 'inline' });
    expect(result.body.toString()).toBe('<html>ok</html>');
  });

  it('reports the redirect chain and the final URL after several hops across hosts', async () => {
    const result = await safeFetch(`${base()}/r1`, opts());
    expect(result.finalUrl).toBe(`http://b.fixture.org:${port}/page`);
    expect(result.redirects).toEqual([`${base()}/r1`, `${base()}/r2`]);
  });

  it('truncate mode returns the first maxBytes instead of failing, and says so', async () => {
    const result = await safeFetch(`${base()}/long`, opts({ maxBytes: 1000, truncate: true }));
    expect(result.truncated).toBe(true);
    expect(result.body).toHaveLength(1000);
    const chunked = await safeFetch(`${base()}/long-chunked`, opts({ maxBytes: 2500, truncate: true }));
    expect(chunked.truncated).toBe(true);
    expect(chunked.body).toHaveLength(2500);
    expect((await safeFetch(`${base()}/page`, opts({ truncate: true }))).truncated).toBe(false);
  });

  it('without truncate mode the size cap still fails with too-large', async () => {
    await expect(safeFetch(`${base()}/long`, opts({ maxBytes: 1000 }))).rejects.toMatchObject({ reason: 'too-large' });
    await expect(safeFetch(`${base()}/long-chunked`, opts({ maxBytes: 2500 }))).rejects.toMatchObject({ reason: 'too-large' });
  });

  it('readBody can skip a body by its headers', async () => {
    const result = await safeFetch(`${base()}/zip`, opts({ readBody: ({ contentType }) => contentType === 'text/html' }));
    expect(result).toMatchObject({ bodySkipped: true, contentType: 'application/zip', contentDisposition: 'attachment; filename=a.zip' });
    expect(result.body).toHaveLength(0);
    const page = await safeFetch(`${base()}/page`, opts({ readBody: ({ contentType }) => contentType === 'text/html' }));
    expect(page.bodySkipped).toBe(false);
    expect(page.body.length).toBeGreaterThan(0);
  });

  it('totalTimeoutMs cuts off a server that keeps the socket busy', async () => {
    const started = Date.now();
    await expect(safeFetch(`${base()}/drip`, opts({ timeoutMs: 5000, totalTimeoutMs: 200, maxBytes: 1_000_000 }))).rejects.toMatchObject({ reason: 'timeout' });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('errors carry the status and where the fetch got to', async () => {
    const err = await safeFetch(`${base()}/r1-missing`, opts()).catch((e: unknown) => e);
    expect(err).toMatchObject({ reason: 'http', status: 404, finalUrl: `${base()}/r1-missing`, redirects: [] });
    const looped = await safeFetch(`${base()}/chain`, opts({ maxRedirects: 2 })).catch((e: unknown) => e);
    expect(looped).toMatchObject({ reason: 'http', status: null });
    expect((looped as { redirects: string[] }).redirects).toHaveLength(3);
  });

  it('keeps every guarantee: a redirect into a private address is blocked and marked private-address', async () => {
    const err = await safeFetch(`${base()}/to-private`, opts()).catch((e: unknown) => e);
    expect(err).toMatchObject({ reason: 'blocked', blockedBy: 'private-address' });
    expect((err as { redirects: string[] }).redirects).toEqual([`${base()}/to-private`]);
  });

  it('keeps every guarantee: redirects to other ports or with credentials are blocked by policy, not as private', async () => {
    await expect(safeFetch(`${base()}/to-port`, opts())).rejects.toMatchObject({ reason: 'blocked', blockedBy: 'policy' });
    await expect(safeFetch(`${base()}/to-creds`, opts())).rejects.toMatchObject({ reason: 'blocked', blockedBy: 'policy' });
  });

  it('keeps every guarantee: the default policy marks private hosts as private-address', async () => {
    await expect(safeFetch('http://127.0.0.1/x', { maxBytes: 100, timeoutMs: 500, resolver })).rejects.toMatchObject({ reason: 'blocked', blockedBy: 'private-address' });
    await expect(safeFetch('http://private.fixture.org/x', { maxBytes: 100, timeoutMs: 500, resolver })).rejects.toMatchObject({ reason: 'blocked', blockedBy: 'private-address' });
    await expect(safeFetch('file:///etc/passwd', { maxBytes: 100, timeoutMs: 500, resolver })).rejects.toMatchObject({ reason: 'blocked', blockedBy: 'policy' });
  });

  it('sends the caller headers and no cookie or referer', async () => {
    seen.length = 0;
    await safeFetch(`${base()}/page`, opts({ headers: { 'user-agent': 'RheaLinkPreview/1.0 (+https://example.test)', accept: 'text/html' } }));
    expect(seen.at(-1)).toMatchObject({ ua: 'RheaLinkPreview/1.0 (+https://example.test)', accept: 'text/html', cookie: undefined, referer: undefined });
  });
});
