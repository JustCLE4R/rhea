import type { MediaErrorCode } from '@utilix/shared';
import { MediaError } from '../errors';

/**
 * Maps yt-dlp stderr to client-safe error codes. yt-dlp's messages are not a stable API, so this
 * is best-effort with a safe fallback; the raw stderr only ever goes to server logs.
 * Order matters: more specific patterns first.
 */
const RULES: readonly (readonly [RegExp, MediaErrorCode, string?])[] = [
  [/unsupported url/i, 'UNSUPPORTED_PLATFORM'],
  [/tunnel connection failed|proxyerror|unable to connect to proxy|destination not allowed/i, 'PRIVATE_URL_NOT_ALLOWED',
    'The media source redirected to a destination that is not allowed.'],
  [/sign in to confirm you(?:'|’)?re not a bot|confirm you are not a robot/i, 'EXTRACTION_FAILED',
    'The platform is temporarily blocking requests from this server. Please try again later.'],
  [/http error 429|too many requests|rate[- ]limit/i, 'EXTRACTION_FAILED',
    'The platform is rate-limiting this server. Please try again later.'],
  [/\bdrm\b|drm[- ]protected/i, 'DRM_PROTECTED'],
  [/sign in to confirm your age|age[- ]restricted|age[- ]gated|inappropriate for some users|confirm your age/i, 'AGE_RESTRICTED'],
  [/private video|video is private|this (?:post|account|content) is private|is a private/i, 'MEDIA_PRIVATE'],
  [/not available in your country|geo[- ]?restrict|blocked it in your country|not made this video available in your country|available in your (?:region|location)/i, 'GEO_RESTRICTED'],
  [/members[- ]only|join this channel|subscriber[- ]only|premium members|requires (?:a )?(?:subscription|payment|purchase)|paywall/i, 'AUTHENTICATION_REQUIRED'],
  [/login required|log in to|requires? (?:login|authentication|an account)|you need to log in|use --cookies|--cookies-from-browser|account credentials|authentication/i, 'AUTHENTICATION_REQUIRED'],
  [/live event will begin|premieres? in|is upcoming|scheduled/i, 'MEDIA_UNAVAILABLE', 'This media has not been published yet.'],
  [/is (?:currently )?live|live stream|is_live|livestream/i, 'LIVE_NOT_SUPPORTED'],
  [/requested format is not available|format(?:s)? (?:is|are) not available|no video formats found/i, 'UNSUPPORTED_FORMAT'],
  [/larger than max-filesize|max-filesize/i, 'FILE_TOO_LARGE'],
  [/http error 404|not found|does not exist|no longer available|has been removed|was deleted|has been terminated/i, 'MEDIA_NOT_FOUND'],
  [/video unavailable|content (?:is )?(?:not )?available|unavailable/i, 'MEDIA_UNAVAILABLE'],
  [/timed out|timeout/i, 'EXTRACTION_TIMEOUT'],
  [/postprocessing|ffmpeg|merg(?:e|ing) (?:failed|error)|conversion failed/i, 'PROCESSING_FAILED'],
];

/** Returns the most relevant `ERROR:` line (yt-dlp prefixes fatal messages with it). */
export function lastErrorLine(stderr: string): string {
  const lines = stderr.split(/\r?\n/).filter((line) => line.trim() !== '');
  const errors = lines.filter((line) => line.startsWith('ERROR:'));
  return (errors.at(-1) ?? lines.at(-1) ?? '').slice(0, 2000);
}

export function classifyYtDlpError(stderr: string, context: 'inspect' | 'download'): MediaError {
  const line = lastErrorLine(stderr);
  for (const [pattern, code, message] of RULES) {
    if (pattern.test(line)) {
      // ffmpeg-ish words appearing during inspection are not processing failures.
      if (code === 'PROCESSING_FAILED' && context === 'inspect') continue;
      return new MediaError(code, message);
    }
  }
  return new MediaError(context === 'inspect' ? 'EXTRACTION_FAILED' : 'DOWNLOAD_FAILED');
}
