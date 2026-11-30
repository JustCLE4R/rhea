import http from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type EgressProxy, startEgressProxy } from './egress-proxy';
import type { Resolver } from './net-guard';

/** Sends a raw CONNECT through the proxy and resolves with the status line + an echo round-trip. */
function connectThrough(proxyPort: number, authority: string, payload = 'ping'): Promise<{ status: string; echoed: string }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxyPort, '127.0.0.1', () => {
      socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
    });
    let buffer = '';
    let status = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      if (!status && buffer.includes('\r\n\r\n')) {
        status = buffer.split('\r\n')[0] ?? '';
        buffer = buffer.slice(buffer.indexOf('\r\n\r\n') + 4);
        if (status.includes('200')) socket.write(payload);
        else {
          socket.end();
          resolve({ status, echoed: '' });
        }
      } else if (status && buffer.length >= payload.length) {
        socket.end();
        resolve({ status, echoed: buffer });
      }
    });
    socket.on('error', reject);
  });
}

function httpThrough(proxyPort: number, target: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: proxyPort, method: 'GET', path: target }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('egress proxy (SSRF enforcement)', () => {
  let echoServer: net.Server;
  let httpServer: http.Server;
  let echoPort = 0;
  let httpPort = 0;
  const blocked: string[] = [];
  let strict: EgressProxy;
  let permissive: EgressProxy;

  const resolver: Resolver = async (host) => {
    if (host === 'evil.example.org') return [{ address: '127.0.0.1', family: 4 }];
    if (host === 'fixture.test-host.org') return [{ address: '127.0.0.1', family: 4 }];
    throw new Error('ENOTFOUND');
  };

  beforeAll(async () => {
    echoServer = net.createServer((s) => s.pipe(s));
    await new Promise<void>((r) => echoServer.listen(0, '127.0.0.1', r));
    echoPort = (echoServer.address() as net.AddressInfo).port;

    httpServer = http.createServer((req, res) => res.end(`hello ${req.headers.host ?? ''}`));
    await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', r));
    httpPort = (httpServer.address() as net.AddressInfo).port;

    strict = await startEgressProxy({ allowedPorts: [80, 443, echoPort, httpPort], resolver, onBlocked: (i) => blocked.push(i.host) });
    // Test-only policy that treats loopback as allowed, to prove the forwarding path works.
    permissive = await startEgressProxy({
      allowedPorts: [echoPort, httpPort],
      resolver,
      isAllowedAddress: (a) => a === '127.0.0.1',
    });
  });

  afterAll(async () => {
    await Promise.all([strict.close(), permissive.close()]);
    await new Promise<void>((r) => echoServer.close(() => r()));
    await new Promise<void>((r) => httpServer.close(() => r()));
  });

  it('refuses CONNECT tunnels to loopback IPs', async () => {
    const result = await connectThrough(strict.port, `127.0.0.1:${echoPort}`);
    expect(result.status).toContain('403');
  });

  it('refuses hostnames that resolve to private addresses (DNS rebinding / internal names)', async () => {
    const result = await connectThrough(strict.port, `evil.example.org:${echoPort}`);
    expect(result.status).toContain('403');
    expect(blocked).toContain('evil.example.org');
  });

  it('refuses IPv6 loopback and IPv4-mapped forms', async () => {
    expect((await connectThrough(strict.port, `[::1]:${echoPort}`)).status).toContain('403');
    expect((await connectThrough(strict.port, `[::ffff:127.0.0.1]:${echoPort}`)).status).toContain('403');
  });

  it('refuses plain-HTTP requests to private destinations', async () => {
    const result = await httpThrough(strict.port, `http://127.0.0.1:${httpPort}/`);
    expect(result.status).toBe(403);
    const metadata = await httpThrough(strict.port, 'http://169.254.169.254/latest/meta-data/');
    expect(metadata.status).toBe(403);
  });

  it('refuses ports outside the allowlist even for allowed hosts', async () => {
    const result = await connectThrough(permissive.port, `127.0.0.1:22`);
    expect(result.status).toContain('403');
  });

  it('tunnels CONNECT traffic to allowed destinations', async () => {
    const result = await connectThrough(permissive.port, `fixture.test-host.org:${echoPort}`, 'hello-tunnel');
    expect(result.status).toContain('200');
    expect(result.echoed).toBe('hello-tunnel');
  });

  it('forwards plain HTTP to allowed destinations with the original Host header', async () => {
    const result = await httpThrough(permissive.port, `http://fixture.test-host.org:${httpPort}/path`);
    expect(result.status).toBe(200);
    expect(result.body).toBe(`hello fixture.test-host.org:${httpPort}`);
  });

  it('rejects malformed CONNECT targets', async () => {
    const result = await connectThrough(strict.port, 'no-port-here');
    expect(result.status).toContain('400');
  });
});
