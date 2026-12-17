/**
 * The wire format between the worker and the browser agent (Batch 4.9, design §2–§3). Plain types and
 * limits only, so both sides (and the tests) share one definition without sharing code paths.
 */

export const VIEWPORT = { width: 1280, height: 800 } as const;

/** Hard limits per capture (design §3 row 7). The agent enforces them; the worker waits a little longer. */
export const CAPTURE_LIMITS = {
  navigationMs: 15_000,
  settleMs: 3_000,
  /** The whole job is killed here whatever it is doing. */
  jobMs: 25_000,
  /** The worker gives up slightly later, so the agent's own answer wins when it can still send one. */
  clientMs: 30_000,
  maxWebpBytes: 400 * 1024,
  maxRequestUrls: 300,
  maxFrames: 20,
  maxUrlLength: 2048,
} as const;

export interface CaptureRequest {
  url: string;
}

export interface CaptureFrame {
  url: string;
  width: number;
  height: number;
}

/** What the browser saw. The worker alone decides what it means (heuristics.ts). */
export interface CaptureSuccess {
  ok: true;
  finalUrl: string;
  /** Main-frame response status, or null when there was none (for example the browser's own error page). */
  status: number | null;
  title: string;
  /** `cf-mitigated` header present on the main response. */
  cfMitigated: boolean;
  /** `http(s)` request URLs the page made (capped), for challenge-platform detection. */
  requestUrls: string[];
  /** Child frames with their rendered size, for captcha detection. */
  frames: CaptureFrame[];
  popups: number;
  downloads: number;
  /** The viewport screenshot, base64 WebP. */
  webp: string;
}

export type CaptureFailureReason = 'timeout' | 'navigation' | 'browser' | 'busy' | 'too-large' | 'bad-request';

export interface CaptureFailure {
  ok: false;
  reason: CaptureFailureReason;
  message: string;
}

export type CaptureReport = CaptureSuccess | CaptureFailure;
