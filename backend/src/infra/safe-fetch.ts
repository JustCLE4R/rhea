import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { assertSafeHostname, resolvePublicAddresses, type Resolver, systemResolver, UrlGuardError } from './net-guard';

/**
 * SSRF-safe HTTP(S) GET for small resources (e.g. thumbnails). The hostname is vetted and resolved
 * once, then the socket is pinned to that exact public IP via a custom `lookup` (TLS SNI and Host
 * still use the hostname), so DNS rebinding can't redirect the connection. Every redirect is
 * re-validated the same way. The body is capped and buffered (small resources only).
 *
 * Batch 4.8 additions (all optional, the defaults behave as before): the result reports the final URL
 * and the redirect chain; `truncate` keeps the first `maxBytes` instead of failing with `too-large`
 * (a link preview needs only the `<head>`); `readBody` can skip a body by its headers; `totalTimeoutMs`
 * is a deadline for the whole fetch, so a slow-drip server cannot hold a request open.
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
  /** Keep the first `maxBytes` and report `truncated` instead of failing with `too-large`. */
  truncate?: boolean;
  /** Return false to skip reading the body (it comes back empty, `bodySkipped` is true). */
  readBody?: (info: { contentType: string | null; contentDisposition: string | null }) => boolean;
  /** Deadline for all hops together (`timeoutMs` is only the idle time of one socket). */
  totalTimeoutMs?: number;
}

export interface SafeFetchResult {
  status: number;
  contentType: string | null;
  contentDisposition: string | null;
  body: Buffer;
  /** The URL that finally answered (after redirects). */
  finalUrl: string;
  /** URLs requested before the final one, in order (empty without redirects). */
  redirects: string[];
  truncated: boolean;
  bodySkipped: boolean;
}

export class SafeFetchError extends Error {
  readonly reason: 'blocked' | 'too-large' | 'timeout' | 'http' | 'network';
  /** For `blocked`: `private-address` when a host resolved to a non-public address, else `policy` (scheme, port, credentials). */
  readonly blockedBy: 'private-address' | 'policy' | null;
  /** For `http`: the upstream status. */
  status: number | null = null;
  /** Where the fetch had got to when it failed (the URL of the failing hop, and the hops before it). */
  finalUrl: string | null = null;
  redirects: string[] = [];

  constructor(reason: SafeFetchError['reason'], message: string, blockedBy: SafeFetchError['blockedBy'] = null) {
    super(message);
    this.name = 'SafeFetchError';
    this.reason = reason;
    this.blockedBy = reason === 'blocked' ? (blockedBy ?? 'policy') : null;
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
      if (!first || addresses.some((a) => !options.isAllowedAddress?.(a.address))) throw new SafeFetchError('blocked', 'Address not allowed.', 'private-address');
      return first;
    }
    const hostname = assertSafeHostname(url.hostname);
    const addresses = await resolvePublicAddresses(hostname, resolver);
    const first = addresses[0];
    if (!first) throw new SafeFetchError('blocked', 'Host did not resolve.');
    return first;
  } catch (err) {
    if (err instanceof SafeFetchError) throw err;
    if (err instanceof UrlGuardError) throw new SafeFetchError('blocked', err.message, err.code === 'PRIVATE_URL_NOT_ALLOWED' ? 'private-address' : 'policy');
    throw new SafeFetchError('network', 'Host could not be resolved.');
  }
}

interface HopResult {
  status: number;
  location: string | null;
  contentType: string | null;
  contentDisposition: string | null;
  body: Buffer;
  truncated: boolean;
  bodySkipped: boolean;
}

function requestOnce(url: URL, pinned: { address: string; family: number }, options: SafeFetchOptions, deadline: number | null): Promise<HopResult> {
  return new Promise((resolve, reject) => {
    let deadlineTimer: NodeJS.Timeout | null = null;
    const fail = (error: unknown) => {
      if (deadlineTimer) clearTimeout(deadlineTimer);
      reject(error);
    };
    const lookup: LookupFunction = (_hostname, lookupOptions, callback) => {
      if (lookupOptions.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
      else callback(null, pinned.address, pinned.family);
    };
    const client = url.protocol === 'https:' ? https : http;
    const req = client.get(
      url,
      { lookup, timeout: options.timeoutMs, headers: { 'user-agent': 'Rhea/1.0', accept: 'image/*', ...options.headers } },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === 'string' ? res.headers.location : null;
        const contentType = typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : null;
        const contentDisposition = typeof res.headers['content-disposition'] === 'string' ? res.headers['content-disposition'] : null;
        const finish = (result: HopResult) => {
          if (deadlineTimer) clearTimeout(deadlineTimer);
          resolve(result);
        };
        if (status >= 300 && status < 400) {
          res.resume();
          finish({ status, location, contentType, contentDisposition, body: Buffer.alloc(0), truncated: false, bodySkipped: true });
          return;
        }
        if (status === 200 && options.readBody && !options.readBody({ contentType, contentDisposition })) {
          res.destroy();
          finish({ status, location, contentType, contentDisposition, body: Buffer.alloc(0), truncated: false, bodySkipped: true });
          return;
        }
        const declared = Number(res.headers['content-length']);
        if (!options.truncate && Number.isFinite(declared) && declared > options.maxBytes) {
          res.destroy();
          fail(new SafeFetchError('too-large', 'Response too large.'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let done = false;
        res.on('data', (chunk: Buffer) => {
          if (done) return;
          size += chunk.length;
          if (size > options.maxBytes) {
            if (!options.truncate) {
              res.destroy();
              fail(new SafeFetchError('too-large', 'Response too large.'));
              return;
            }
            done = true;
            chunks.push(chunk.subarray(0, chunk.length - (size - options.maxBytes)));
            res.destroy();
            finish({ status, location, contentType, contentDisposition, body: Buffer.concat(chunks), truncated: true, bodySkipped: false });
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (!done) finish({ status, location, contentType, contentDisposition, body: Buffer.concat(chunks), truncated: false, bodySkipped: false });
        });
        res.on('error', () => {
          if (!done) fail(new SafeFetchError('network', 'Response failed.'));
        });
      },
    );
    req.on('timeout', () => req.destroy(new SafeFetchError('timeout', 'Request timed out.')));
    req.on('error', (err) => {
      fail(err instanceof SafeFetchError ? err : new SafeFetchError('network', 'Request failed.'));
    });
    if (deadline !== null) {
      deadlineTimer = setTimeout(() => req.destroy(new SafeFetchError('timeout', 'Request timed out.')), Math.max(1, deadline - Date.now()));
    }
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
  const deadline = options.totalTimeoutMs ? Date.now() + options.totalTimeoutMs : null;
  const redirects: string[] = [];
  const annotate = (err: unknown, status: number | null = null): never => {
    if (err instanceof SafeFetchError) {
      err.finalUrl = url.toString();
      err.redirects = [...redirects];
      if (status !== null) err.status = status;
    }
    throw err;
  };
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let response: HopResult;
    try {
      const pinned = await vet(url, options);
      response = await requestOnce(url, pinned, options, deadline);
    } catch (err) {
      return annotate(err);
    }
    if (response.status >= 300 && response.status < 400 && response.location) {
      redirects.push(url.toString());
      try {
        url = new URL(response.location, url);
      } catch {
        return annotate(new SafeFetchError('http', 'Redirect to an invalid URL.'));
      }
      continue;
    }
    if (response.status !== 200) return annotate(new SafeFetchError('http', `Upstream answered ${response.status}.`), response.status);
    return {
      status: response.status,
      contentType: response.contentType,
      contentDisposition: response.contentDisposition,
      body: response.body,
      finalUrl: url.toString(),
      redirects,
      truncated: response.truncated,
      bodySkipped: response.bodySkipped,
    };
  }
  return annotate(new SafeFetchError('http', 'Too many redirects.'));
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
