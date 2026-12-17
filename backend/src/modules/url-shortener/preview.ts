import { safeFetch, SafeFetchError, type SafeFetchOptions, sniffImageType } from '../../infra/safe-fetch';
import { ShortenerError } from './errors';
import { decodeBody, EMPTY_META, extractPreviewMeta, isHtmlType, type PreviewMeta } from './preview-html';
import { BLOCKED_MESSAGE, computeWarnings, type FetchOutcome, isAttachment, type PreviewWarning } from './preview-warnings';

/**
 * Visit-time link preview (Batch 4.8, design §3): fetches the destination through `safeFetch`, reads
 * its `<head>`, fetches the preview image, and keeps the result in a small bounded in-process cache.
 * The visitor's browser never contacts the destination; the image is served from here (D27 pattern).
 */

export interface PreviewConfig {
  /** `URL_SHORTENER_PREVIEW_FETCH`. When false no request leaves the server for a destination. */
  fetchEnabled: boolean;
  userAgent: string;
  pageMaxBytes: number;
  pageTimeoutMs: number;
  pageTotalTimeoutMs: number;
  maxRedirects: number;
  imageMaxBytes: number;
  imageTimeoutMs: number;
  imageTotalTimeoutMs: number;
  successTtlMs: number;
  failureTtlMs: number;
  maxEntries: number;
  /** Entries that keep image bytes at once (so memory stays near `maxImages × imageMaxBytes`). */
  maxImages: number;
}

export const DEFAULT_PREVIEW_CONFIG: Omit<PreviewConfig, 'fetchEnabled' | 'userAgent'> = {
  pageMaxBytes: 512 * 1024,
  pageTimeoutMs: 5_000,
  pageTotalTimeoutMs: 7_000,
  maxRedirects: 5,
  imageMaxBytes: 1024 * 1024,
  imageTimeoutMs: 5_000,
  imageTotalTimeoutMs: 4_000,
  successTtlMs: 60 * 60_000,
  failureTtlMs: 5 * 60_000,
  maxEntries: 500,
  maxImages: 32,
};

export interface PreviewImage {
  type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'image/avif';
  bytes: Buffer;
}

/** What the page and the `/go` route need to know about a destination. */
export interface PreviewView {
  targetUrl: string;
  outcome: FetchOutcome;
  /** The URL the destination finally answered from, when known. */
  finalUrl: string | null;
  meta: PreviewMeta;
  hasImage: boolean;
  warnings: PreviewWarning[];
  blocked: boolean;
}

interface Entry {
  targetUrl: string;
  outcome: FetchOutcome;
  finalUrl: string | null;
  meta: PreviewMeta;
  image: PreviewImage | null;
  expiresAt: number;
}

export type TargetGuard = (url: string) => Promise<void>;

export interface PreviewServiceDeps {
  config: PreviewConfig;
  /** Re-checks the destination now (DNS may have changed since the link was made). Throws ShortenerError. */
  guard: TargetGuard;
  /** Resolver / address-policy / port overrides, for tests only. */
  fetchOptions?: Pick<SafeFetchOptions, 'resolver' | 'isAllowedAddress' | 'allowedPorts'>;
  now?: () => number;
  logger?: { warn(obj: object, msg: string): void };
}

export class PreviewService {
  private readonly entries = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<Entry>>();
  private imageCount = 0;
  private readonly deps: PreviewServiceDeps;

  constructor(deps: PreviewServiceDeps) {
    this.deps = deps;
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  get size(): number {
    return this.entries.size;
  }

  get imagesCached(): number {
    return this.imageCount;
  }

  private viewOf(entry: Entry): PreviewView {
    return {
      targetUrl: entry.targetUrl,
      outcome: entry.outcome,
      finalUrl: entry.finalUrl,
      meta: entry.meta,
      hasImage: entry.image !== null,
      warnings: computeWarnings(entry.targetUrl, entry.outcome),
      blocked: entry.outcome.kind === 'blocked',
    };
  }

  private remove(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.image) this.imageCount -= 1;
    this.entries.delete(key);
  }

  private store(key: string, entry: Entry): void {
    this.remove(key);
    this.entries.set(key, entry);
    if (entry.image) this.imageCount += 1;
    // Oldest first: a Map iterates in insertion order and hits are re-inserted, so this is LRU.
    while (this.entries.size > this.deps.config.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.remove(oldest);
    }
    if (this.imageCount > this.deps.config.maxImages) {
      for (const candidate of this.entries.values()) {
        if (this.imageCount <= this.deps.config.maxImages) break;
        if (candidate.image && candidate !== entry) {
          candidate.image = null;
          this.imageCount -= 1;
        }
      }
    }
  }

  private fresh(key: string): Entry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.remove(key);
      return null;
    }
    // Re-insert to mark it recently used.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  private async entryFor(targetUrl: string): Promise<Entry> {
    const cached = this.fresh(targetUrl);
    if (cached) return cached;
    const running = this.inflight.get(targetUrl);
    if (running) return running;
    const task = this.load(targetUrl)
      .then((entry) => {
        this.store(targetUrl, entry);
        return entry;
      })
      .finally(() => {
        this.inflight.delete(targetUrl);
      });
    this.inflight.set(targetUrl, task);
    return task;
  }

  /** The preview for a destination: cached for about an hour, about five minutes when it failed. */
  async get(targetUrl: string): Promise<PreviewView> {
    return this.viewOf(await this.entryFor(targetUrl));
  }

  async getImage(targetUrl: string): Promise<PreviewImage | null> {
    return (await this.entryFor(targetUrl)).image;
  }

  /**
   * The reason a destination must not be opened (it now resolves to a private address), or null. A
   * cached answer is used; otherwise only the cheap address check runs, never the page fetch.
   */
  async blockedReason(targetUrl: string): Promise<string | null> {
    const cached = this.fresh(targetUrl);
    const outcome = cached ? cached.outcome : await this.checkGuard(targetUrl);
    return outcome?.kind === 'blocked' ? outcome.message : null;
  }

  private async checkGuard(targetUrl: string): Promise<Extract<FetchOutcome, { kind: 'blocked' | 'failed' }> | null> {
    try {
      await this.deps.guard(targetUrl);
      return null;
    } catch (err) {
      if (err instanceof ShortenerError) {
        if (err.shortenerCode === 'PRIVATE_URL_NOT_ALLOWED') return { kind: 'blocked', message: BLOCKED_MESSAGE };
        if (err.shortenerCode === 'SELF_REFERENCE_NOT_ALLOWED') return { kind: 'blocked', message: 'This link points back at this site\u2019s own short links, so it cannot be opened from here.' };
        return { kind: 'failed', reason: 'network', status: null, finalUrl: null };
      }
      this.deps.logger?.warn({ err }, 'short link preview: guard failed unexpectedly');
      return { kind: 'failed', reason: 'network', status: null, finalUrl: null };
    }
  }

  private async load(targetUrl: string): Promise<Entry> {
    const { config } = this.deps;
    const ttl = (ok: boolean) => this.now() + (ok ? config.successTtlMs : config.failureTtlMs);
    const base = { targetUrl, finalUrl: null as string | null, meta: EMPTY_META, image: null as PreviewImage | null };

    const refused = await this.checkGuard(targetUrl);
    if (refused) return { ...base, outcome: refused, expiresAt: ttl(false) };
    if (!config.fetchEnabled) return { ...base, outcome: { kind: 'disabled' }, expiresAt: ttl(false) };

    try {
      const page = await safeFetch(targetUrl, {
        ...this.deps.fetchOptions,
        maxBytes: config.pageMaxBytes,
        timeoutMs: config.pageTimeoutMs,
        totalTimeoutMs: config.pageTotalTimeoutMs,
        maxRedirects: config.maxRedirects,
        truncate: true,
        headers: { 'user-agent': config.userAgent, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1' },
        // Only a web page is read; a download or a PDF is reported by its headers and never pulled in.
        readBody: ({ contentType, contentDisposition }) => isHtmlType(contentType) && !isAttachment(contentDisposition),
      });
      const outcome: FetchOutcome = { kind: 'ok', finalUrl: page.finalUrl, contentType: page.contentType, contentDisposition: page.contentDisposition };
      let meta = EMPTY_META;
      if (!page.bodySkipped && page.body.length > 0) {
        try {
          meta = extractPreviewMeta(decodeBody(page.body, page.contentType), page.finalUrl);
        } catch (err) {
          this.deps.logger?.warn({ err }, 'short link preview: could not read the page head');
        }
      }
      const image = meta.imageUrl ? await this.loadImage(meta.imageUrl) : null;
      return { targetUrl, outcome, finalUrl: page.finalUrl, meta, image, expiresAt: ttl(true) };
    } catch (err) {
      return { ...base, ...this.failure(err), expiresAt: ttl(false) };
    }
  }

  private failure(err: unknown): { outcome: FetchOutcome; finalUrl: string | null } {
    if (err instanceof SafeFetchError) {
      const finalUrl = err.finalUrl;
      // A redirect that leads to a private address is as dangerous for the visitor as a private destination.
      if (err.reason === 'blocked' && err.blockedBy === 'private-address') return { outcome: { kind: 'blocked', message: BLOCKED_MESSAGE }, finalUrl };
      if (err.reason === 'http') {
        return { outcome: { kind: 'failed', reason: err.status === null ? 'redirects' : 'http', status: err.status, finalUrl }, finalUrl };
      }
      const reason = err.reason === 'timeout' ? 'timeout' : err.reason === 'too-large' ? 'too-large' : 'network';
      return { outcome: { kind: 'failed', reason, status: null, finalUrl }, finalUrl };
    }
    this.deps.logger?.warn({ err }, 'short link preview: unexpected failure');
    return { outcome: { kind: 'failed', reason: 'network', status: null, finalUrl: null }, finalUrl: null };
  }

  private async loadImage(imageUrl: string): Promise<PreviewImage | null> {
    const { config } = this.deps;
    try {
      const result = await safeFetch(imageUrl, {
        ...this.deps.fetchOptions,
        maxBytes: config.imageMaxBytes,
        timeoutMs: config.imageTimeoutMs,
        totalTimeoutMs: config.imageTotalTimeoutMs,
        maxRedirects: 3,
        headers: { 'user-agent': config.userAgent, accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9' },
      });
      // Trust the bytes, not the header: SVG (script-capable) and anything unknown is dropped.
      const type = sniffImageType(result.body);
      return type ? { type, bytes: result.body } : null;
    } catch {
      return null;
    }
  }
}
