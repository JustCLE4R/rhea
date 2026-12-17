import { CAPTURE_LIMITS, type CaptureFailure, type CaptureReport } from './protocol';

/** What the worker needs from the browser: one capture per call. Faked in tests. */
export interface ScreenshotCapturer {
  capture(url: string): Promise<CaptureReport>;
}

const failure = (reason: CaptureFailure['reason'], message: string): CaptureFailure => ({ ok: false, reason, message });

/** Largest answer accepted: a base64 WebP at the size cap plus the report around it. */
const MAX_RESPONSE_BYTES = Math.ceil((CAPTURE_LIMITS.maxWebpBytes * 4) / 3) + 256 * 1024;

/** Talks to the browser agent over `browser_net`. The secret is a bearer token (design §3 row 4). */
export class HttpScreenshotCapturer implements ScreenshotCapturer {
  private readonly baseUrl: string;
  private readonly secret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: { baseUrl: string; secret: string; fetchImpl?: typeof fetch }) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.secret = options.secret;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async capture(url: string): Promise<CaptureReport> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/capture`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.secret}`, 'content-type': 'application/json' },
        body: JSON.stringify({ url }),
        signal: AbortSignal.timeout(CAPTURE_LIMITS.clientMs),
      });
      const text = await response.text();
      if (text.length > MAX_RESPONSE_BYTES) return failure('browser', 'The browser answered with too much data.');
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return failure('browser', `The browser answered with status ${response.status} and no report.`);
      }
      return isReport(body) ? body : failure('browser', 'The browser answered with an unexpected report.');
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) return failure('timeout', 'The browser did not answer in time.');
      return failure('browser', 'The browser could not be reached.');
    }
  }
}

function isReport(value: unknown): value is CaptureReport {
  if (typeof value !== 'object' || value === null) return false;
  const report = value as Record<string, unknown>;
  if (report.ok === false) return typeof report.reason === 'string' && typeof report.message === 'string';
  return (
    report.ok === true &&
    typeof report.finalUrl === 'string' &&
    (report.status === null || typeof report.status === 'number') &&
    typeof report.title === 'string' &&
    typeof report.cfMitigated === 'boolean' &&
    Array.isArray(report.requestUrls) &&
    Array.isArray(report.frames) &&
    typeof report.webp === 'string'
  );
}
