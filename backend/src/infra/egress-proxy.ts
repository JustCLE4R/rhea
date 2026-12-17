import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import { assertSafeHostname, resolvePublicAddresses, type Resolver, systemResolver, UrlGuardError } from './net-guard';

/**
 * SSRF-enforcing forward proxy for subprocesses (yt-dlp is started with `--proxy`).
 *
 * Every outbound connection — the first page, each redirect, every CDN/manifest/segment
 * request — passes through here. The proxy resolves the hostname itself, refuses any
 * non-public address, and connects to the exact IP it vetted, so there is no window for
 * DNS rebinding between the check and the connection.
 *
 * Supports HTTPS tunnelling (`CONNECT`) and absolute-form plain HTTP requests. Listens on
 * loopback only by default; Batch 4.9 binds a second instance to the worker's address on `browser_net`.
 */

export interface EgressProxyOptions {
  allowedPorts?: readonly number[];
  resolver?: Resolver;
  /** Idle socket timeout (ms). */
  idleTimeoutMs?: number;
  maxConnections?: number;
  /** Address to listen on. Defaults to loopback; the browser's proxy (Batch 4.9) binds the worker's `browser_net` address. */
  host?: string;
  /** Port to listen on. Defaults to a random free port. */
  port?: number;
  onBlocked?: (info: { host: string; port: number; reason: string }) => void;
  /** Test hook: overrides the public-address policy (e.g. to allow a local fixture server). */
  isAllowedAddress?: (address: string) => boolean;
}

export interface EgressProxy {
  readonly url: string;
  readonly port: number;
  close(): Promise<void>;
}

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function parseHostPort(authority: string): { host: string; port: number } | null {
  const match = /^(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(authority);
  if (!match?.[1] || !match[2]) return null;
  const port = Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host: match[1].replace(/^\[|\]$/g, ''), port };
}

export async function startEgressProxy(options: EgressProxyOptions = {}): Promise<EgressProxy> {
  const allowedPorts = new Set(options.allowedPorts ?? [80, 443]);
  const resolver = options.resolver ?? systemResolver;
  const idleTimeoutMs = options.idleTimeoutMs ?? 60_000;

  /** Returns a vetted IP for host:port or throws with a reason. */
  async function vet(host: string, port: number): Promise<string> {
    if (!allowedPorts.has(port)) throw new UrlGuardError('PRIVATE_URL_NOT_ALLOWED', `port ${port} not allowed`);
    if (options.isAllowedAddress) {
      const addresses = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await resolver(host);
      const first = addresses[0];
      if (!first || addresses.some((a) => !options.isAllowedAddress?.(a.address))) {
        throw new UrlGuardError('PRIVATE_URL_NOT_ALLOWED', 'address not allowed');
      }
      return first.address;
    }
    const hostname = assertSafeHostname(host);
    const addresses = await resolvePublicAddresses(hostname, resolver);
    const first = addresses[0];
    if (!first) throw new UrlGuardError('INVALID_URL', 'unresolvable');
    return first.address;
  }

  function block(host: string, port: number, err: unknown): void {
    options.onBlocked?.({ host, port, reason: err instanceof Error ? err.message : 'blocked' });
  }

  const tunnels = new Set<Duplex>();

  const server = http.createServer((req, res) => {
    // Plain HTTP via proxy uses absolute-form request targets: `GET http://host/path HTTP/1.1`.
    let target: URL;
    try {
      target = new URL(req.url ?? '');
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (target.protocol !== 'http:') {
      res.writeHead(400).end();
      return;
    }
    const port = target.port ? Number(target.port) : 80;
    const host = target.hostname.replace(/^\[|\]$/g, '');

    vet(host, port).then(
      (address) => {
        const headers: http.OutgoingHttpHeaders = {};
        for (const [key, value] of Object.entries(req.headers)) {
          if (!HOP_BY_HOP.has(key.toLowerCase()) && value !== undefined) headers[key] = value;
        }
        headers.host = target.host;
        const upstream = http.request(
          {
            host: address,
            port,
            method: req.method,
            path: `${target.pathname}${target.search}`,
            headers,
            setHost: false,
            timeout: idleTimeoutMs,
          },
          (upstreamRes) => {
            const outHeaders: http.OutgoingHttpHeaders = {};
            for (const [key, value] of Object.entries(upstreamRes.headers)) {
              if (!HOP_BY_HOP.has(key.toLowerCase()) && value !== undefined) outHeaders[key] = value;
            }
            res.writeHead(upstreamRes.statusCode ?? 502, outHeaders);
            upstreamRes.pipe(res);
          },
        );
        upstream.on('timeout', () => upstream.destroy());
        upstream.on('error', () => {
          if (!res.headersSent) res.writeHead(502);
          res.end();
        });
        req.pipe(upstream);
      },
      (err: unknown) => {
        block(host, port, err);
        res.writeHead(403, { 'content-type': 'text/plain' }).end('Destination not allowed');
      },
    );
  });

  server.on('connect', (req: http.IncomingMessage, clientSocket: Duplex, head: Buffer) => {
    const parsed = parseHostPort(req.url ?? '');
    if (!parsed) {
      clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const { host, port } = parsed;
    tunnels.add(clientSocket);
    clientSocket.on('close', () => tunnels.delete(clientSocket));
    clientSocket.on('error', () => clientSocket.destroy());

    vet(host, port).then(
      (address) => {
        const upstream = net.connect({ host: address, port });
        tunnels.add(upstream);
        upstream.on('close', () => tunnels.delete(upstream));
        upstream.setTimeout(idleTimeoutMs, () => upstream.destroy());
        upstream.once('connect', () => {
          clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
          if (head.length > 0) upstream.write(head);
          upstream.pipe(clientSocket);
          clientSocket.pipe(upstream);
        });
        upstream.on('error', () => {
          clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        });
        clientSocket.on('close', () => upstream.destroy());
      },
      (err: unknown) => {
        block(host, port, err);
        clientSocket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      },
    );
  });

  server.maxConnections = options.maxConnections ?? 128;
  server.keepAliveTimeout = idleTimeoutMs;

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, options.host ?? '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Egress proxy failed to bind.');

  return {
    url: `http://${options.host ?? '127.0.0.1'}:${address.port}`,
    port: address.port,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of tunnels) socket.destroy();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
