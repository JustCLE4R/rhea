import { type ShotRecord, assessCapture } from './heuristics';
import type { ScreenshotCapturer } from './capture-client';
import type { ShotStore } from './store';
import { CAPTURE_LIMITS } from './protocol';

export type ScreenshotJobOutcome =
  | { kind: 'stored'; state: ShotRecord['state']; signal: string; bytes: number }
  | { kind: 'refused' }
  | { kind: 'capped' }
  | { kind: 'failed'; reason: string };

export interface ProcessorDeps {
  store: ShotStore;
  capturer: ScreenshotCapturer;
  /** Re-checks the destination right before the browser opens it (DNS may have changed). Throws to refuse. */
  guard: (url: string) => Promise<void>;
  hourlyCap: number;
  now?: () => number;
  logger?: { info(obj: object, msg: string): void; warn(obj: object, msg: string): void };
}

/**
 * One `link-screenshot` job (design §2): guard, hourly cap, capture, judge, store. The browser is the only
 * thing that touches the destination; the worker holds the result and decides what it is worth.
 */
export async function processScreenshotJob(url: string, deps: ProcessorDeps): Promise<ScreenshotJobOutcome> {
  const now = deps.now ?? Date.now;
  try {
    await deps.guard(url);
  } catch {
    await deps.store.markFailed(url);
    return { kind: 'refused' };
  }

  // Counted when the job starts, so a flood of failing sites still hits the cap.
  if ((await deps.store.countStart(now())) > deps.hourlyCap) return { kind: 'capped' };

  const report = await deps.capturer.capture(url);
  if (!report.ok) {
    await deps.store.markFailed(url);
    deps.logger?.warn({ reason: report.reason }, 'screenshot failed');
    return { kind: 'failed', reason: report.reason };
  }

  const webp = Buffer.from(report.webp, 'base64');
  if (webp.length > CAPTURE_LIMITS.maxWebpBytes) {
    await deps.store.markFailed(url);
    return { kind: 'failed', reason: 'too-large' };
  }
  const assessment = assessCapture(report, webp.length);
  const record: ShotRecord = { state: assessment.state, takenAt: now(), finalUrl: report.finalUrl, status: report.status };
  // Only a shown or challenge image is worth keeping; the others are recorded so the page is not retried per visit.
  const keep = assessment.state === 'ok' || assessment.state === 'challenge' ? webp : Buffer.alloc(0);
  await deps.store.save(url, record, keep);
  deps.logger?.info({ state: assessment.state, signal: assessment.signal, bytes: webp.length, popups: report.popups, downloads: report.downloads }, 'screenshot stored');
  return { kind: 'stored', state: assessment.state, signal: assessment.signal, bytes: webp.length };
}
