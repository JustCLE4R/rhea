import type { PreviewView } from '../preview';
import { isHtmlType } from '../preview-html';
import { isAttachment } from '../preview-warnings';
import { decideEnqueue, type EnqueueDecision, isShowable, type ShotRecord } from './heuristics';
import type { ScreenshotQueue } from './queue';
import type { ShotStore } from './store';

export interface ScreenshotConfig {
  hourlyCap: number;
  refreshMs: number;
  queueMax: number;
}

export const DEFAULT_SCREENSHOT_CONFIG: ScreenshotConfig = { hourlyCap: 60, refreshMs: 60 * 60_000, queueMax: 20 };

export interface ScreenshotServiceDeps {
  store: ShotStore;
  queue: ScreenshotQueue;
  config: ScreenshotConfig;
  now?: () => number;
  logger?: { warn(obj: object, msg: string): void };
}

export type RequestResult = EnqueueDecision | 'ineligible' | 'no-worker' | 'error' | 'queued-duplicate';

/** Whether the preview fetch already showed the destination is not a web page worth a screenshot. */
export function isScreenshotCandidate(view: PreviewView | null): boolean {
  if (view === null) return true;
  const { outcome } = view;
  if (outcome.kind === 'blocked' || outcome.kind === 'disabled') return false;
  if (outcome.kind === 'ok') return isHtmlType(outcome.contentType) && !isAttachment(outcome.contentDisposition);
  // A failed page fetch (a 403 for our bot user agent, a timeout) can still work in a real browser.
  return true;
}

/**
 * The API side of Batch 4.9: decides whether a destination needs a screenshot and queues it, and reads the
 * stored result for the page. Every Redis or queue failure is swallowed into "no screenshot", so the page
 * stays exactly as in Batch 4.8 (design §2 "When it's off").
 */
export class ScreenshotService {
  private readonly deps: ScreenshotServiceDeps;

  constructor(deps: ScreenshotServiceDeps) {
    this.deps = deps;
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** Queues a screenshot when the destination has none that is fresh. `view` is the 4.8 preview when known. */
  async request(targetUrl: string, view: PreviewView | null): Promise<RequestResult> {
    if (!isScreenshotCandidate(view)) return 'ineligible';
    try {
      const { store, queue, config } = this.deps;
      const now = this.now();
      const [record, failedRecently, hourCount] = await Promise.all([store.getRecord(targetUrl), store.hasFailed(targetUrl), store.hourCount(now)]);
      // Cheap, local reasons first: only ask the queue when a screenshot is really wanted.
      const early = decideEnqueue({ now, record, failedRecently, refreshMs: config.refreshMs, hourCount, hourlyCap: config.hourlyCap, waiting: 0, queueMax: config.queueMax });
      if (early !== 'enqueue') return early;
      if (!(await queue.hasWorker())) return 'no-worker';
      const decision = decideEnqueue({
        now,
        record,
        failedRecently,
        refreshMs: config.refreshMs,
        hourCount,
        hourlyCap: config.hourlyCap,
        waiting: await queue.pending(),
        queueMax: config.queueMax,
      });
      if (decision !== 'enqueue') return decision;
      return (await queue.add(targetUrl)) ? 'enqueue' : 'queued-duplicate';
    } catch (err) {
      this.deps.logger?.warn({ err }, 'screenshot: could not queue');
      return 'error';
    }
  }

  /** The stored screenshot's record when the page may show it, else null. */
  async shown(targetUrl: string): Promise<ShotRecord | null> {
    try {
      const record = await this.deps.store.getRecord(targetUrl);
      return isShowable(record) ? record : null;
    } catch (err) {
      this.deps.logger?.warn({ err }, 'screenshot: could not read');
      return null;
    }
  }

  /** The WebP bytes for `/s/:code/screenshot`, or null. */
  async image(targetUrl: string): Promise<Buffer | null> {
    try {
      if ((await this.shown(targetUrl)) === null) return null;
      const bytes = await this.deps.store.getImage(targetUrl);
      return bytes && bytes.length > 0 ? bytes : null;
    } catch (err) {
      this.deps.logger?.warn({ err }, 'screenshot: could not read image');
      return null;
    }
  }
}
