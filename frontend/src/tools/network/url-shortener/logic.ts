import {
  type ProblemDetails,
  SHORT_CODE_PATTERN,
  SHORT_LINK_PATH_PREFIX,
  SHORT_LINK_TARGET_MAX_LENGTH,
  type ShortLink,
  type ShortLinkExpiry,
} from '@rhea/shared';

/**
 * Pure helpers for the URL Shortener tool. The server is the authority on every rule; these checks
 * only give instant feedback and mirror the server's (`backend/src/modules/url-shortener/`).
 */

/** Production host; the current page host is added at runtime (dev, other domains). */
export const DEFAULT_SITE_HOSTS: readonly string[] = ['tools.yudistira.dev'];

export const EXPIRY_OPTIONS: readonly { value: ShortLinkExpiry; label: string }[] = [
  { value: 'never', label: 'Never' },
  { value: '1h', label: '1 hour' },
  { value: '1d', label: '1 day' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: '365d', label: '1 year' },
];

export type TargetCheck = { ok: true; url: string } | { ok: false; error: string };

const PRIVATE_HOST_SUFFIXES = ['.localhost', '.local', '.localdomain', '.internal', '.lan', '.home.arpa', '.test', '.invalid', '.example'];

/** Fast client-side check for obviously private hosts (the server also resolves DNS). */
export function looksPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (host === 'localhost' || PRIVATE_HOST_SUFFIXES.some((s) => host.endsWith(s))) return true;
  if (host.includes(':')) {
    // IPv6 literal: loopback, unspecified, unique-local (fc00::/7), link-local (fe80::/10), mapped IPv4.
    return host === '::1' || host === '::' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith('::ffff:');
  }
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  // Single-label names (`backend`, `router`) only resolve on private networks.
  return !host.includes('.');
}

function decodedPath(pathname: string): string {
  let current = pathname;
  for (let i = 0; i < 3; i += 1) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      return current;
    }
    if (next === current) break;
    current = next;
  }
  return current;
}

/** True when `url` is a `/s/` short link on one of this site's hosts (shortening it would loop). */
export function isSelfReference(url: URL, siteHosts: readonly string[]): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!siteHosts.map((h) => h.toLowerCase()).includes(host)) return false;
  const path = decodedPath(url.pathname).replace(/\/{2,}/g, '/').toLowerCase();
  return path === '/s' || path.startsWith(SHORT_LINK_PATH_PREFIX);
}

/** Validates a destination URL: http(s) only, no credentials, not private, not a loop. */
export function checkTargetUrl(raw: string, siteHosts: readonly string[]): TargetCheck {
  const input = raw.trim();
  if (input === '') return { ok: false, error: 'Enter the link to shorten.' };
  if (input.length > SHORT_LINK_TARGET_MAX_LENGTH) return { ok: false, error: `The link is longer than ${SHORT_LINK_TARGET_MAX_LENGTH} characters.` };
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, error: 'Include the scheme, e.g. https://example.com/page.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'Only http:// and https:// links can be shortened.' };
  if (url.username !== '' || url.password !== '') return { ok: false, error: 'Links with a username or password in them are not allowed.' };
  if (looksPrivateHost(url.hostname)) return { ok: false, error: 'Links to local or private network addresses are not allowed.' };
  if (isSelfReference(url, siteHosts)) return { ok: false, error: 'That is already a short link on this site.' };
  return { ok: true, url: url.toString() };
}

/** Lowercases and trims a custom alias (codes are case-insensitive). */
export function normalizeAlias(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Null when valid (an empty alias is valid: the server picks a random code). */
export function aliasError(raw: string): string | null {
  const alias = normalizeAlias(raw);
  if (alias === '') return null;
  if (alias.length < 3) return 'Use at least 3 characters.';
  if (alias.length > 32) return 'Use at most 32 characters.';
  if (/[^a-z0-9-]/.test(alias)) return 'Use only letters, digits and hyphens.';
  if (alias.startsWith('-') || alias.endsWith('-')) return 'Start and end with a letter or digit.';
  if (alias.includes('--')) return 'Avoid double hyphens.';
  return SHORT_CODE_PATTERN.test(alias) ? null : 'This alias is not valid.';
}

/** Full short URL from the page origin and the server's `shortPath` (`/s/<code>`). */
export function shortUrl(origin: string, shortPath: string): string {
  return `${origin.replace(/\/+$/, '')}${shortPath}`;
}

/**
 * Extracts a code from a pasted short URL (`https://host/s/abc`), a path (`/s/abc`) or a bare code.
 * Returns null when nothing code-like is found.
 */
export function parseShortCode(input: string): string | null {
  let value = input.trim();
  if (value === '') return null;
  try {
    value = new URL(value).pathname;
  } catch {
    // not an absolute URL: treat as a path or bare code
  }
  const match = value.match(/^\/?s\/([^/?#]+)\/?$/i);
  const code = normalizeAlias(match?.[1] ?? value);
  return SHORT_CODE_PATTERN.test(code) ? code : null;
}

const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86_400_000],
  ['month', 30 * 86_400_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

function relative(ms: number): string {
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of UNITS) {
    if (Math.abs(ms) >= size) return rtf.format(Math.round(ms / size), unit);
  }
  return ms >= 0 ? 'in under a minute' : 'just now';
}

export interface ExpiryState {
  state: 'never' | 'active' | 'expired';
  label: string;
}

/** Human description of a link's expiry relative to `now`. Invalid dates count as never. */
export function describeExpiry(expiresAt: string | null, now: Date): ExpiryState {
  if (expiresAt === null) return { state: 'never', label: 'Never expires' };
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return { state: 'never', label: 'Never expires' };
  const diff = at - now.getTime();
  if (diff <= 0) return { state: 'expired', label: `Expired ${relative(diff)}` };
  return { state: 'active', label: `Expires ${relative(diff)}` };
}

/** Plain-text record of a new link and its one-time owner token, for the user to keep. */
export function ownerTokenFile(link: ShortLink, url: string, ownerToken: string): string {
  return [
    'Rhea URL Shortener: owner token',
    '',
    `Short link:  ${url}`,
    `Destination: ${link.targetUrl}`,
    `Created:     ${link.createdAt}`,
    `Expires:     ${link.expiresAt ?? 'never'}`,
    `Owner token: ${ownerToken}`,
    '',
    'Keep this token private. It is the only way to see preview and continue counts or delete the link',
    '(URL Shortener tool > Manage a link). It cannot be recovered: only its hash is stored.',
    '',
  ].join('\n');
}

export function ownerTokenFileName(code: string): string {
  return `short-link-${code}-owner-token.txt`;
}

export interface FriendlyError {
  message: string;
  /** True when the request was blocked by the access gate (Cloudflare Access sign-in needed). */
  needsSignIn: boolean;
}

/** Maps an API problem (or a network failure, `null`) to UI text. */
export function friendlyError(problem: ProblemDetails | null): FriendlyError {
  if (!problem) {
    return {
      message: 'The request did not reach the server. If this site asks you to sign in for link creation, sign in and try again.',
      needsSignIn: true,
    };
  }
  if (!problem.code && (problem.status === 401 || problem.status === 403)) {
    return { message: 'Creating and managing links requires signing in.', needsSignIn: true };
  }
  switch (problem.code) {
    case 'LINK_NOT_FOUND':
      return { message: 'No link matches this code and owner token. Check both, or the link was already deleted.', needsSignIn: false };
    case 'SERVICE_DISABLED':
      return { message: 'The URL shortener is turned off on this server.', needsSignIn: false };
    case 'RATE_LIMITED':
      return { message: 'Too many requests. Wait a minute and try again.', needsSignIn: false };
    default:
      return { message: problem.detail ?? problem.title, needsSignIn: false };
  }
}
