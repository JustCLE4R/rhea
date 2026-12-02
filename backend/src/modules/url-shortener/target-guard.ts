import { SHORT_LINK_PATH_PREFIX, SHORT_LINK_TARGET_MAX_LENGTH } from '@rhea/shared';
import { type Resolver, systemResolver, UrlGuardError, validatePublicHttpUrl } from '../../infra/net-guard';
import { ShortenerError } from './errors';

/** Decodes percent-escapes repeatedly (max 3 rounds) so `/%73/x` or `/%2573/x` cannot hide a `/s/` path. */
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

/** True when `url` points back at this site's own short-link redirector (a redirect loop). */
export function isSelfReference(url: URL, siteHosts: readonly string[]): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!siteHosts.includes(host)) return false;
  const path = decodedPath(url.pathname).replace(/\/{2,}/g, '/').toLowerCase();
  const prefix = SHORT_LINK_PATH_PREFIX.toLowerCase(); // "/s/"
  return path === prefix.slice(0, -1) || path.startsWith(prefix);
}

/**
 * Validates a link target: http(s) only, no credentials, default ports, public host whose DNS
 * answers are all public (reuses the backend SSRF guard), and never a `/s/` URL on this site.
 * Returns the normalized URL string (fragment kept: it is part of where the user wants to land).
 */
export async function validateShortLinkTarget(raw: string, siteHosts: readonly string[], resolver: Resolver = systemResolver): Promise<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > SHORT_LINK_TARGET_MAX_LENGTH) throw new ShortenerError('INVALID_URL');

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ShortenerError('INVALID_URL', 'The URL is malformed. Include the scheme, e.g. https://example.com.');
  }
  // Check the loop first: the site host is public, so the SSRF guard alone would accept it.
  if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isSelfReference(parsed, siteHosts)) {
    throw new ShortenerError('SELF_REFERENCE_NOT_ALLOWED');
  }

  let vetted: URL;
  try {
    vetted = await validatePublicHttpUrl(trimmed, resolver);
  } catch (err) {
    if (err instanceof UrlGuardError) throw new ShortenerError(err.code, err.message);
    throw err;
  }
  vetted.hash = parsed.hash;
  const normalized = vetted.toString();
  if (normalized.length > SHORT_LINK_TARGET_MAX_LENGTH) throw new ShortenerError('INVALID_URL', 'URL is too long.');
  return normalized;
}
