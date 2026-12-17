import { z } from 'zod';

/**
 * URL Shortener API contracts (`/api/v1/url-shortener/*`) and the public redirect path (`/s/:code`).
 * The backend validates requests with these schemas; the frontend parses responses with them.
 */

export const URL_SHORTENER_BASE = '/url-shortener';

/** Public redirect prefix served by the backend (nginx `location /s/`), outside `/api`. */
export const SHORT_LINK_PATH_PREFIX = '/s/';

/** Header carrying the one-time owner (management) token for stats and deletion. */
export const SHORT_LINK_OWNER_TOKEN_HEADER = 'x-owner-token';

export const SHORT_LINK_TARGET_MAX_LENGTH = 2048;

/** Auto-generated codes: 8 characters from an alphabet without look-alikes (0/o, 1/l/i). */
export const SHORT_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const SHORT_CODE_LENGTH = 8;

/**
 * Codes are case-insensitive (always stored lowercase): 3–32 of `a-z`, `0-9` and `-`,
 * starting and ending with a letter or digit, no double hyphens.
 */
export const SHORT_CODE_PATTERN = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{1,30})[a-z0-9]$/;

export const urlShortenerErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'INVALID_URL',
  'PRIVATE_URL_NOT_ALLOWED',
  'SELF_REFERENCE_NOT_ALLOWED',
  'INVALID_ALIAS',
  'ALIAS_TAKEN',
  'LINK_NOT_FOUND',
  'LINK_EXPIRED',
  /** The destination now resolves to a private network address; `/s/:code/go` refuses to continue (Batch 4.8). */
  'LINK_BLOCKED',
  'RATE_LIMITED',
  'SERVICE_DISABLED',
  'INTERNAL_ERROR',
]);
export type UrlShortenerErrorCode = z.infer<typeof urlShortenerErrorCodeSchema>;

/** How long a new link stays active. `never` = no expiry. */
export const shortLinkExpirySchema = z.enum(['never', '1h', '1d', '7d', '30d', '90d', '365d']);
export type ShortLinkExpiry = z.infer<typeof shortLinkExpirySchema>;

export const SHORT_LINK_EXPIRY_MS: Readonly<Record<ShortLinkExpiry, number | null>> = {
  never: null,
  '1h': 3_600_000,
  '1d': 86_400_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000,
  '90d': 90 * 86_400_000,
  '365d': 365 * 86_400_000,
};

export const shortCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(SHORT_CODE_PATTERN, 'Use 3–32 lowercase letters, digits or single hyphens, starting and ending with a letter or digit.');

export const createShortLinkRequestSchema = z.object({
  url: z.string().trim().min(1, 'URL is required.').max(SHORT_LINK_TARGET_MAX_LENGTH, 'URL is too long.'),
  /** Optional custom alias; omitted or empty = random code. */
  alias: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), shortCodeSchema.optional()),
  expiresIn: shortLinkExpirySchema.default('never'),
});
export type CreateShortLinkRequest = z.input<typeof createShortLinkRequestSchema>;
export type CreateShortLinkInput = z.output<typeof createShortLinkRequestSchema>;

/** Public view of a link (returned to its owner only). */
export const shortLinkSchema = z.object({
  code: z.string(),
  /** Path relative to the site origin, e.g. `/s/abc12345`. */
  shortPath: z.string(),
  targetUrl: z.string(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
  /** Visitors who clicked Continue on the preview page (`/s/:code/go`). Before Batch 4.8 this counted every redirect. */
  clickCount: z.number().int().nonnegative(),
  /** Times the preview page (`/s/:code`) was opened (Batch 4.8). Includes link-unfurl bots. */
  previewCount: z.number().int().nonnegative(),
  expired: z.boolean(),
});
export type ShortLink = z.infer<typeof shortLinkSchema>;

/** Creation response: the only time `ownerToken` is ever returned (only its SHA-256 is stored). */
export const createShortLinkResponseSchema = shortLinkSchema.extend({
  ownerToken: z.string(),
});
export type CreateShortLinkResponse = z.infer<typeof createShortLinkResponseSchema>;

export const deleteShortLinkResponseSchema = z.object({
  code: z.string(),
  deleted: z.literal(true),
});
export type DeleteShortLinkResponse = z.infer<typeof deleteShortLinkResponseSchema>;

export const urlShortenerHealthSchema = z.object({
  status: z.enum(['ok', 'disabled']),
  timestamp: z.iso.datetime(),
});
export type UrlShortenerHealth = z.infer<typeof urlShortenerHealthSchema>;
