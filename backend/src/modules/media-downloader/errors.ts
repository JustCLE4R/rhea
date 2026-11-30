import type { MediaErrorCode } from '@utilix/shared';
import { HttpProblem } from '../../plugins/error-handler';

const DEFAULTS: Readonly<Record<MediaErrorCode, readonly [status: number, message: string]>> = {
  INVALID_URL: [400, 'The URL is not valid.'],
  UNSUPPORTED_PLATFORM: [422, 'This website is not supported by the media downloader.'],
  PRIVATE_URL_NOT_ALLOWED: [400, 'URLs pointing to private or local addresses are not allowed.'],
  MEDIA_NOT_FOUND: [404, 'The media could not be found at this URL.'],
  MEDIA_UNAVAILABLE: [422, 'This media is not available.'],
  MEDIA_PRIVATE: [403, 'This media is private.'],
  AUTHENTICATION_REQUIRED: [403, 'This media requires signing in, which the downloader does not support.'],
  GEO_RESTRICTED: [451, 'This media is not available in the server’s region.'],
  AGE_RESTRICTED: [403, 'This media is age-restricted and requires signing in.'],
  DRM_PROTECTED: [422, 'This media is DRM-protected and cannot be downloaded.'],
  LIVE_NOT_SUPPORTED: [422, 'Live streams are not supported.'],
  PLAYLIST_NOT_SUPPORTED: [422, 'Playlists are not supported; use the URL of a single video.'],
  DURATION_LIMIT_EXCEEDED: [422, 'This media is longer than the allowed maximum duration.'],
  UNSUPPORTED_FORMAT: [422, 'The selected format is not available for this media.'],
  INSPECTION_EXPIRED: [410, 'This inspection has expired. Inspect the URL again.'],
  EXTRACTION_FAILED: [502, 'The media information could not be extracted.'],
  DOWNLOAD_FAILED: [502, 'The download failed.'],
  PROCESSING_FAILED: [500, 'Processing the downloaded media failed.'],
  FILE_TOO_LARGE: [413, 'The media is larger than the allowed maximum file size.'],
  RATE_LIMITED: [429, 'Too many requests. Please wait and try again.'],
  QUEUE_FULL: [503, 'The download queue is full. Please try again later.'],
  TOO_MANY_ACTIVE_JOBS: [429, 'You already have the maximum number of active downloads.'],
  JOB_NOT_FOUND: [404, 'Download job not found.'],
  JOB_NOT_READY: [409, 'The download is not finished yet.'],
  JOB_EXPIRED: [410, 'This download has expired.'],
  JOB_CANCELLED: [409, 'This download was cancelled.'],
  JOB_FAILED: [409, 'This download failed.'],
  STORAGE_LIMIT_EXCEEDED: [507, 'The server is out of download storage. Please try again later.'],
  EXTRACTION_TIMEOUT: [504, 'The media source took too long to respond.'],
  SERVICE_DISABLED: [503, 'The media downloader is currently disabled.'],
  INTERNAL_ERROR: [500, 'An unexpected internal error occurred.'],
};

export function defaultMessage(code: MediaErrorCode): string {
  return DEFAULTS[code][1];
}

export function statusFor(code: MediaErrorCode): number {
  return DEFAULTS[code][0];
}

/** A client-safe Media Downloader failure. `message` must never contain stderr, paths or URLs with tokens. */
export class MediaError extends HttpProblem {
  readonly mediaCode: MediaErrorCode;

  constructor(code: MediaErrorCode, message?: string, headers: Record<string, string> = {}) {
    super(statusFor(code), code, message ?? defaultMessage(code), headers);
    this.name = 'MediaError';
    this.mediaCode = code;
  }
}

export function isMediaError(err: unknown): err is MediaError {
  return err instanceof MediaError;
}
