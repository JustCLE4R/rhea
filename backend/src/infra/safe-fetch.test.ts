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
