import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { assertSafeHostname, resolvePublicAddresses, type Resolver, systemResolver, UrlGuardError } from './net-guard';

/**
 * SSRF-safe HTTP(S) GET for small resources (e.g. thumbnails). The hostname is vetted and resolved
 * once, then the socket is pinned to that exact public IP via a custom `lookup` (TLS SNI and Host
 * still use the hostname), so DNS rebinding can't redirect the connection. Every redirect is
 * re-validated the same way. The body is capped and buffered (small resources only).
 */

export interface SafeFetchOptions {
  maxBytes: number;
  timeoutMs: number;
  maxRedirects?: number;
  /** Ports that may be contacted (default 80/443). */
  allowedPorts?: readonly number[];
  resolver?: Resolver;
  /** Test hook: replaces the public-address policy (e.g. to allow a loopback fixture server). */
  isAllowedAddress?: (address: string) => boolean;
  headers?: Record<string, string>;
}

export interface SafeFetchResult {
  status: number;
  contentType: string | null;
  body: Buffer;
}

export class SafeFetchError extends Error {
  readonly reason: 'blocked' | 'too-large' | 'timeout' | 'http' | 'network';

  constructor(reason: SafeFetchError['reason'], message: string) {
    super(message);
    this.name = 'SafeFetchError';
    this.reason = reason;
  }
}

async function vet(url: URL, options: SafeFetchOptions): Promise<{ address: string; family: number }> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new SafeFetchError('blocked', 'Only http(s) is allowed.');
  if (url.username || url.password) throw new SafeFetchError('blocked', 'Credentials in URLs are not allowed.');
  const port = url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port);
  if (!(options.allowedPorts ?? [80, 443]).includes(port)) throw new SafeFetchError('blocked', 'Only default ports are allowed.');
  const resolver = options.resolver ?? systemResolver;
  try {
    if (options.isAllowedAddress) {
      const host = url.hostname.replace(/^\[|\]$/g, '');
      const addresses = await resolver(host).catch(() => [{ address: host, family: host.includes(':') ? 6 : 4 }]);
      const first = addresses[0];
      if (!first || addresses.some((a) => !options.isAllowedAddress?.(a.address))) throw new SafeFetchError('blocked', 'Address not allowed.');
      return first;
    }
    const hostname = assertSafeHostname(url.hostname);
    const addresses = await resolvePublicAddresses(hostname, resolver);
    const first = addresses[0];
    if (!first) throw new SafeFetchError('blocked', 'Host did not resolve.');
    return first;
  } catch (err) {
    if (err instanceof SafeFetchError) throw err;
    if (err instanceof UrlGuardError) throw new SafeFetchError('blocked', err.message);
    throw new SafeFetchError('network', 'Host could not be resolved.');
  }
}

function requestOnce(url: URL, pinned: { address: string; family: number }, options: SafeFetchOptions): Promise<{ status: number; location: string | null; contentType: string | null; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const lookup: LookupFunction = (_hostname, lookupOptions, callback) => {
      if (lookupOptions.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
      else callback(null, pinned.address, pinned.family);
    };
    const client = url.protocol === 'https:' ? https : http;
    const req = client.get(
      url,
      { lookup, timeout: options.timeoutMs, headers: { 'user-agent': 'Utilix/1.0', accept: 'image/*', ...options.headers } },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === 'string' ? res.headers.location : null;
        const contentType = typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : null;
        if (status >= 300 && status < 400) {
          res.resume();
          resolve({ status, location, contentType, body: Buffer.alloc(0) });
          return;
        }
        const declared = Number(res.headers['content-length']);
        if (Number.isFinite(declared) && declared > options.maxBytes) {
          res.destroy();
          reject(new SafeFetchError('too-large', 'Response too large.'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > options.maxBytes) {
            res.destroy();
            reject(new SafeFetchError('too-large', 'Response too large.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({ status, location, contentType, body: Buffer.concat(chunks) }));
        res.on('error', () => reject(new SafeFetchError('network', 'Response failed.')));
      },
    );
    req.on('timeout', () => req.destroy(new SafeFetchError('timeout', 'Request timed out.')));
    req.on('error', (err) => reject(err instanceof SafeFetchError ? err : new SafeFetchError('network', 'Request failed.')));
  });
}

export async function safeFetch(rawUrl: string, options: SafeFetchOptions): Promise<SafeFetchResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SafeFetchError('blocked', 'Invalid URL.');
  }
  const maxRedirects = options.maxRedirects ?? 3;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const pinned = await vet(url, options);
    const response = await requestOnce(url, pinned, options);
    if (response.status >= 300 && response.status < 400 && response.location) {
      url = new URL(response.location, url);
      continue;
    }
    if (response.status !== 200) throw new SafeFetchError('http', `Upstream answered ${response.status}.`);
    return { status: response.status, contentType: response.contentType, body: response.body };
  }
  throw new SafeFetchError('http', 'Too many redirects.');
}

/** Detects common web image formats by signature (never trust the upstream Content-Type alone). */
export function sniffImageType(body: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'image/avif' | null {
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return 'image/jpeg';
  if (body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (body.length >= 12 && body.toString('ascii', 0, 4) === 'RIFF' && body.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (body.length >= 6 && (body.toString('ascii', 0, 6) === 'GIF87a' || body.toString('ascii', 0, 6) === 'GIF89a')) return 'image/gif';
  if (body.length >= 12 && body.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(body.toString('ascii', 8, 12))) return 'image/avif';
  return null;
}
