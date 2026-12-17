import { describe, expect, it } from 'vitest';
import type { CaptureReport } from './protocol';
import type { ScreenshotCapturer } from './capture-client';
import { HttpScreenshotCapturer } from './capture-client';
import { BLANK_MAX_BYTES, shotKey } from './heuristics';
import { processScreenshotJob } from './processor';
import { FakeScreenshotQueue } from './queue';
import { DEFAULT_SCREENSHOT_CONFIG, isScreenshotCandidate, ScreenshotService } from './service';
import { MemoryShotStore } from './store';
import type { PreviewView } from '../preview';
import { EMPTY_META } from '../preview-html';

const URL1 = 'https://example.com/a';
const webp = (bytes: number) => Buffer.alloc(bytes, 7).toString('base64');
const okReport = (patch: Partial<Extract<CaptureReport, { ok: true }>> = {}, bytes = 20_000): CaptureReport => ({
  ok: true,
  finalUrl: URL1,
  status: 200,
  title: 'Example',
  cfMitigated: false,
  requestUrls: [URL1],
  frames: [],
  popups: 0,
  downloads: 0,
  webp: webp(bytes),
  ...patch,
});
const capturer = (report: CaptureReport): ScreenshotCapturer & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    capture: async (url) => {
      calls.push(url);
      return report;
    },
  };
};
const view = (outcome: PreviewView['outcome']): PreviewView => ({ targetUrl: URL1, outcome, finalUrl: null, meta: EMPTY_META, hasImage: false, warnings: [], blocked: outcome.kind === 'blocked' });

describe('processScreenshotJob', () => {
  const deps = (store: MemoryShotStore, cap: ScreenshotCapturer, extra: { hourlyCap?: number; guard?: (url: string) => Promise<void>; now?: () => number } = {}) => ({
    store,
    capturer: cap,
    guard: extra.guard ?? (async () => undefined),
    hourlyCap: extra.hourlyCap ?? 60,
    now: extra.now ?? (() => 5_000_000),
  });

  it('stores a usable screenshot as ok', async () => {
    const store = new MemoryShotStore();
    const outcome = await processScreenshotJob(URL1, deps(store, capturer(okReport())));
    expect(outcome).toMatchObject({ kind: 'stored', state: 'ok' });
    expect(await store.getRecord(URL1)).toEqual({ state: 'ok', takenAt: 5_000_000, finalUrl: URL1, status: 200 });
    expect((await store.getImage(URL1))?.length).toBe(20_000);
  });

  it('stores a challenge page as challenge, with its image, and a blank one without bytes', async () => {
    const store = new MemoryShotStore();
    await processScreenshotJob(URL1, deps(store, capturer(okReport({ title: 'Just a moment...' }))));
    expect((await store.getRecord(URL1))?.state).toBe('challenge');
    expect((await store.getImage(URL1))?.length).toBe(20_000);

    const blank = new MemoryShotStore();
    await processScreenshotJob(URL1, deps(blank, capturer(okReport({}, BLANK_MAX_BYTES - 1))));
    expect((await blank.getRecord(URL1))?.state).toBe('blank');
    expect((await blank.getImage(URL1))?.length).toBe(0);
  });

  it('marks a failure and stores nothing', async () => {
    const store = new MemoryShotStore();
    const outcome = await processScreenshotJob(URL1, deps(store, capturer({ ok: false, reason: 'timeout', message: 'slow' })));
    expect(outcome).toEqual({ kind: 'failed', reason: 'timeout' });
    expect(await store.hasFailed(URL1)).toBe(true);
    expect(await store.getRecord(URL1)).toBeNull();
  });

  it('refuses, without opening the browser, a destination the guard now rejects', async () => {
    const store = new MemoryShotStore();
    const cap = capturer(okReport());
    const outcome = await processScreenshotJob(URL1, deps(store, cap, { guard: async () => Promise.reject(new Error('private')) }));
    expect(outcome).toEqual({ kind: 'refused' });
    expect(cap.calls).toEqual([]);
    expect(await store.hasFailed(URL1)).toBe(true);
  });

  it('stops at the hourly cap without opening the browser', async () => {
    const store = new MemoryShotStore();
    const cap = capturer(okReport());
    expect(await processScreenshotJob(URL1, deps(store, cap, { hourlyCap: 2 }))).toMatchObject({ kind: 'stored' });
    expect(await processScreenshotJob('https://example.com/b', deps(store, cap, { hourlyCap: 2 }))).toMatchObject({ kind: 'stored' });
    expect(await processScreenshotJob('https://example.com/c', deps(store, cap, { hourlyCap: 2 }))).toEqual({ kind: 'capped' });
    expect(cap.calls).toHaveLength(2);
  });

  it('rejects an image over the size cap', async () => {
    const store = new MemoryShotStore();
    const outcome = await processScreenshotJob(URL1, deps(store, capturer(okReport({}, 400 * 1024 + 1))));
    expect(outcome).toEqual({ kind: 'failed', reason: 'too-large' });
  });
});

describe('ScreenshotService', () => {
  const build = (config = DEFAULT_SCREENSHOT_CONFIG) => {
    const store = new MemoryShotStore();
    const queue = new FakeScreenshotQueue();
    let now = 20_000_000;
    const service = new ScreenshotService({ store, queue, config, now: () => now });
    return { store, queue, service, advance: (ms: number) => (now += ms), now: () => now };
  };

  it('queues once for a burst of requests (one job per destination)', async () => {
    const { queue, service } = build();
    expect(await service.request(URL1, null)).toBe('enqueue');
    expect(await service.request(URL1, null)).toBe('queued-duplicate');
    expect(queue.jobs).toEqual([URL1]);
  });

  it('queues nothing while a fresh one exists, and again once it is stale', async () => {
    const { store, queue, service, advance, now } = build();
    await store.save(URL1, { state: 'ok', takenAt: now() - 5 * 60_000, finalUrl: URL1, status: 200 }, Buffer.from('x'));
    expect(await service.request(URL1, null)).toBe('fresh');
    advance(60 * 60_000);
    expect(await service.request(URL1, null)).toBe('enqueue');
    expect(queue.jobs).toEqual([URL1]);
  });

  it('respects the hourly cap, the queue length cap and a recent failure', async () => {
    const hourly = build({ ...DEFAULT_SCREENSHOT_CONFIG, hourlyCap: 1 });
    await hourly.store.countStart(hourly.now());
    expect(await hourly.service.request(URL1, null)).toBe('hourly-cap');

    const full = build({ ...DEFAULT_SCREENSHOT_CONFIG, queueMax: 2 });
    full.queue.extraPending = 2;
    expect(await full.service.request(URL1, null)).toBe('queue-full');

    const failed = build();
    await failed.store.markFailed(URL1);
    expect(await failed.service.request(URL1, null)).toBe('failed-recently');
    expect([hourly, full, failed].flatMap((x) => x.queue.jobs)).toEqual([]);
  });

  it('queues nothing when no worker listens', async () => {
    const { queue, service } = build();
    queue.worker = false;
    expect(await service.request(URL1, null)).toBe('no-worker');
    expect(queue.jobs).toEqual([]);
  });

  it('never queues blocked, download or non-HTML destinations, but does for a page the bot could not read', async () => {
    const { queue, service } = build();
    expect(await service.request(URL1, view({ kind: 'blocked', message: 'x' }))).toBe('ineligible');
    expect(await service.request(URL1, view({ kind: 'disabled' }))).toBe('ineligible');
    expect(await service.request(URL1, view({ kind: 'ok', finalUrl: URL1, contentType: 'application/pdf', contentDisposition: null }))).toBe('ineligible');
    expect(await service.request(URL1, view({ kind: 'ok', finalUrl: URL1, contentType: 'text/html', contentDisposition: 'attachment; filename=a.html' }))).toBe('ineligible');
    expect(queue.jobs).toEqual([]);
    expect(isScreenshotCandidate(view({ kind: 'ok', finalUrl: URL1, contentType: 'text/html; charset=utf-8', contentDisposition: null }))).toBe(true);
    expect(isScreenshotCandidate(view({ kind: 'failed', reason: 'http', status: 403, finalUrl: null }))).toBe(true);
  });

  it('turns a Redis or queue failure into "no screenshot", never an error', async () => {
    const { store, service } = build();
    store.getRecord = async () => Promise.reject(new Error('redis is down'));
    expect(await service.request(URL1, null)).toBe('error');
    expect(await service.shown(URL1)).toBeNull();
    expect(await service.image(URL1)).toBeNull();
  });

  it('serves only an ok screenshot', async () => {
    const { store, service, now } = build();
    await store.save(URL1, { state: 'challenge', takenAt: now(), finalUrl: URL1, status: 200 }, Buffer.from('challenge'));
    expect(await service.shown(URL1)).toBeNull();
    expect(await service.image(URL1)).toBeNull();
    await store.save(URL1, { state: 'ok', takenAt: now(), finalUrl: URL1, status: 200 }, Buffer.from('webp'));
    expect((await service.shown(URL1))?.state).toBe('ok');
    expect((await service.image(URL1))?.toString()).toBe('webp');
    expect(shotKey(URL1)).toHaveLength(64);
  });
});

describe('HttpScreenshotCapturer', () => {
  it('sends the secret and the URL only, and returns the report', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify(okReport()), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new HttpScreenshotCapturer({ baseUrl: 'http://browser:3001/', secret: 's'.repeat(40), fetchImpl });
    const report = await client.capture(URL1);
    expect(report.ok).toBe(true);
    expect(seen).not.toBeNull();
    const call = seen as unknown as { url: string; init: RequestInit };
    expect(call.url).toBe('http://browser:3001/capture');
    expect((call.init.headers as Record<string, string>).authorization).toBe(`Bearer ${'s'.repeat(40)}`);
    expect(JSON.parse(call.init.body as string)).toEqual({ url: URL1 });
  });

  it('reports an unreachable, malformed or oversized answer as a failure', async () => {
    const client = (fetchImpl: typeof fetch) => new HttpScreenshotCapturer({ baseUrl: 'http://browser:3001', secret: 'x', fetchImpl });
    expect(await client((async () => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch).capture(URL1)).toMatchObject({ ok: false, reason: 'browser' });
    expect(await client((async () => new Response('<html>')) as unknown as typeof fetch).capture(URL1)).toMatchObject({ ok: false, reason: 'browser' });
    expect(await client((async () => new Response(JSON.stringify({ ok: true }))) as unknown as typeof fetch).capture(URL1)).toMatchObject({ ok: false, reason: 'browser' });
    const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' });
    expect(await client((async () => Promise.reject(timeout)) as unknown as typeof fetch).capture(URL1)).toMatchObject({ ok: false, reason: 'timeout' });
  });
});
