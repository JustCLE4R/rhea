import type { UrlShortenerErrorCode } from '@rhea/shared';
import { HttpProblem } from '../../plugins/error-handler';
import { BLOCKED_MESSAGE } from './preview-warnings';

const DEFAULTS: Readonly<Record<UrlShortenerErrorCode, readonly [status: number, message: string]>> = {
  INVALID_REQUEST: [400, 'The request is not valid.'],
  INVALID_URL: [400, 'The URL is not valid.'],
  PRIVATE_URL_NOT_ALLOWED: [400, 'URLs pointing to private or local addresses are not allowed.'],
  SELF_REFERENCE_NOT_ALLOWED: [400, 'Short links cannot point to other short links on this site.'],
  INVALID_ALIAS: [400, 'The custom alias is not valid.'],
  ALIAS_TAKEN: [409, 'This alias is already taken. Choose another one.'],
  LINK_NOT_FOUND: [404, 'Short link not found.'],
  LINK_EXPIRED: [410, 'This short link has expired.'],
  LINK_BLOCKED: [403, BLOCKED_MESSAGE],
  RATE_LIMITED: [429, 'Too many requests. Please wait and try again.'],
  SERVICE_DISABLED: [503, 'The URL shortener is currently disabled.'],
  INTERNAL_ERROR: [500, 'An unexpected internal error occurred.'],
};

/** A client-safe URL Shortener failure (RFC 9457 problem with `code`). */
export class ShortenerError extends HttpProblem {
  readonly shortenerCode: UrlShortenerErrorCode;

  constructor(code: UrlShortenerErrorCode, message?: string, headers: Record<string, string> = {}) {
    const [status, fallback] = DEFAULTS[code];
    super(status, code, message ?? fallback, headers);
    this.name = 'ShortenerError';
    this.shortenerCode = code;
  }
}
