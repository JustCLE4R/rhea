import { createHash } from 'node:crypto';
import { type CaptureSuccess, VIEWPORT } from './protocol';

/**
 * The pure decisions of Batch 4.9: is a screenshot usable, when is one taken, which image the page
 * shows. No I/O here, so every rule is tested directly (design §7).
 */

/**
 * The one constant that decides when a screenshot shows a bot challenge or block page (D55 point 3,
 * design §4). Tune it here; fixtures in heuristics.test.ts pin the current behaviour.
 */
export const CHALLENGE_SIGNALS = {
  /** A request path the challenge platforms load. */
  requestPatterns: [/\/cdn-cgi\/challenge-platform\//i, /\/cdn-cgi\/(?:l\/)?chk_/i, /captcha-delivery\.com/i, /\/_Incapsula_Resource/i, /\/px\/captcha/i],
  /** Page titles that name a challenge or a block. */
  titlePatterns: [
    /just a moment/i,
    /attention required/i,
    /access denied/i,
    /verify (?:you are|you're|that you are) (?:a )?human/i,
    /are you (?:a )?(?:robot|human)/i,
    /checking (?:your )?browser/i,
    /security check/i,
    /ddos protection/i,
    /pardon our interruption/i,
    /human verification/i,
  ],
  /** Main-frame statuses that are a refusal, not a page. */
  statuses: [403, 429, 503],
  /** Frame hosts of captcha widgets. */
  frameHosts: [/(^|\.)hcaptcha\.com$/i, /(^|\.)challenges\.cloudflare\.com$/i, /(^|\.)google\.com$/i, /(^|\.)recaptcha\.net$/i, /(^|\.)captcha-delivery\.com$/i],
  /** A captcha frame counts as "covering the viewport" from this share of it. */
  frameViewportShare: 0.4,
} as const;

/** A WebP this small is a page of one colour (a blank page or an unrendered one): never shown. */
export const BLANK_MAX_BYTES = 2_500;

export type ShotState = 'ok' | 'challenge' | 'blank' | 'error';

export interface ShotAssessment {
  state: ShotState;
  /** The signal that decided it, for logs and tests. */
  signal: string;
}

function frameCoversViewport(frame: { url: string; width: number; height: number }): boolean {
  let host: string;
  let path: string;
  try {
    const url = new URL(frame.url);
    host = url.hostname;
    path = url.pathname;
  } catch {
    return false;
  }
  if (!CHALLENGE_SIGNALS.frameHosts.some((pattern) => pattern.test(host))) return false;
  // google.com also hosts ordinary embeds (maps, YouTube lives elsewhere); only its recaptcha paths count.
  if (/(^|\.)google\.com$/i.test(host) && !/\/recaptcha\//i.test(path)) return false;
  const share = (frame.width * frame.height) / (VIEWPORT.width * VIEWPORT.height);
  return share >= CHALLENGE_SIGNALS.frameViewportShare;
}

/** Decides what a finished capture is worth. `webpBytes` is the decoded size of the image. */
export function assessCapture(report: Pick<CaptureSuccess, 'finalUrl' | 'status' | 'title' | 'cfMitigated' | 'requestUrls' | 'frames'>, webpBytes: number): ShotAssessment {
  if (report.finalUrl.startsWith('chrome-error:') || report.finalUrl === 'about:blank' || report.status === null) {
    return { state: 'error', signal: 'no-response' };
  }
  if (report.cfMitigated) return { state: 'challenge', signal: 'cf-mitigated' };
  if (CHALLENGE_SIGNALS.statuses.includes(report.status as 403 | 429 | 503)) return { state: 'challenge', signal: `status-${report.status}` };
  if (report.requestUrls.some((url) => CHALLENGE_SIGNALS.requestPatterns.some((pattern) => pattern.test(url)))) {
    return { state: 'challenge', signal: 'challenge-request' };
  }
  if (CHALLENGE_SIGNALS.titlePatterns.some((pattern) => pattern.test(report.title))) return { state: 'challenge', signal: 'title' };
  if (report.frames.some(frameCoversViewport)) return { state: 'challenge', signal: 'captcha-frame' };
  // Any other refusal or error status is not a page worth showing either.
  if (report.status >= 400) return { state: 'error', signal: `status-${report.status}` };
  if (webpBytes < BLANK_MAX_BYTES) return { state: 'blank', signal: 'uniform' };
  return { state: 'ok', signal: 'ok' };
}

/** Redis key material for a destination: one stored result and one job per URL, whatever links point at it. */
export function shotKey(targetUrl: string): string {
  return createHash('sha256').update(targetUrl).digest('hex');
}

/** BullMQ job id: derived from the URL so a burst of visits or two links to the same URL are one job. */
export function jobIdFor(targetUrl: string): string {
  return `shot-${shotKey(targetUrl).slice(0, 40)}`;
}

export interface ShotRecord {
  state: ShotState;
  /** Epoch milliseconds. */
  takenAt: number;
  finalUrl: string;
  status: number | null;
}

export type EnqueueDecision = 'enqueue' | 'fresh' | 'failed-recently' | 'hourly-cap' | 'queue-full';

export interface EnqueueInput {
  now: number;
  /** The stored result, or null when there is none. */
  record: ShotRecord | null;
  /** A failure marker is set (the last attempt failed within the failure TTL). */
  failedRecently: boolean;
  refreshMs: number;
  /** Screenshots started this hour. */
  hourCount: number;
  hourlyCap: number;
  waiting: number;
  queueMax: number;
}

/** Whether a destination needs a (new) screenshot now. Order matters: cheap and certain reasons first. */
export function decideEnqueue(input: EnqueueInput): EnqueueDecision {
  if (input.record && input.now - input.record.takenAt < input.refreshMs) return 'fresh';
  if (input.failedRecently) return 'failed-recently';
  if (input.hourCount >= input.hourlyCap) return 'hourly-cap';
  if (input.waiting >= input.queueMax) return 'queue-full';
  return 'enqueue';
}

export type ShownImage = 'screenshot' | 'preview' | 'none';

/** Image order on the preview page (design §5): a usable screenshot, then the destination's own image, then nothing. */
export function chooseImage(input: { screenshot: boolean; ownImage: boolean }): ShownImage {
  if (input.screenshot) return 'screenshot';
  return input.ownImage ? 'preview' : 'none';
}

/** Whether a stored record may be shown (and served by `/screenshot`). */
export function isShowable(record: ShotRecord | null): record is ShotRecord & { state: 'ok' } {
  return record?.state === 'ok';
}

/** "Screenshot taken 12 min ago by this site's server" (text, never part of the image). */
export function screenshotCaption(takenAt: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - takenAt) / 1000));
  let age: string;
  if (seconds < 60) age = 'just now';
  else if (seconds < 3600) age = `${Math.floor(seconds / 60)} min ago`;
  else if (seconds < 86_400) {
    const hours = Math.floor(seconds / 3600);
    age = `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  } else {
    const days = Math.floor(seconds / 86_400);
    age = `${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
  return `Screenshot taken ${age} by this site\u2019s server`;
}
