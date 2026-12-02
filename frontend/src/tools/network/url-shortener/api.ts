import {
  API_BASE_PATH,
  type CreateShortLinkRequest,
  type CreateShortLinkResponse,
  createShortLinkResponseSchema,
  type DeleteShortLinkResponse,
  deleteShortLinkResponseSchema,
  SHORT_LINK_OWNER_TOKEN_HEADER,
  type ShortLink,
  shortLinkSchema,
  URL_SHORTENER_BASE,
  type UrlShortenerHealth,
  urlShortenerHealthSchema,
} from '@rhea/shared';
import { apiFetch, ApiError } from '@/lib/api-client';
import { type FriendlyError, friendlyError } from './logic';

/** Thin client for `/api/v1/url-shortener/*` (same origin; schemas from @rhea/shared). */

const base = URL_SHORTENER_BASE;

/** Opening this URL in a tab triggers the access gate's sign-in (Cloudflare Access) in production. */
export const SIGN_IN_URL = `${API_BASE_PATH}${base}/health`;

export async function fetchHealth(signal?: AbortSignal): Promise<UrlShortenerHealth | null> {
  try {
    return await apiFetch(`${base}/health`, urlShortenerHealthSchema, { signal });
  } catch {
    return null;
  }
}

export function createShortLink(request: CreateShortLinkRequest): Promise<CreateShortLinkResponse> {
  return apiFetch(`${base}/links`, createShortLinkResponseSchema, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
}

export function getShortLink(code: string, ownerToken: string): Promise<ShortLink> {
  return apiFetch(`${base}/links/${encodeURIComponent(code)}`, shortLinkSchema, {
    headers: { [SHORT_LINK_OWNER_TOKEN_HEADER]: ownerToken },
  });
}

export function deleteShortLink(code: string, ownerToken: string): Promise<DeleteShortLinkResponse> {
  return apiFetch(`${base}/links/${encodeURIComponent(code)}`, deleteShortLinkResponseSchema, {
    method: 'DELETE',
    headers: { [SHORT_LINK_OWNER_TOKEN_HEADER]: ownerToken },
  });
}

/** Maps any thrown value from the calls above to UI text. */
export function toFriendlyError(err: unknown): FriendlyError {
  if (err instanceof ApiError) return friendlyError(err.problem);
  return friendlyError(null);
}
