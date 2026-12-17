import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import type { Resolver } from '../../../infra/net-guard';
import { DEFAULT_PREVIEW_CONFIG, PreviewService } from '../preview';
import { type Fixture, startFixture } from '../preview-fixture';
import { InMemoryShortLinkRepository } from '../repository';
import { UrlShortenerService } from '../service';
import { validateShortLinkTarget } from '../target-guard';
import { jobIdFor } from './heuristics';
import { FakeScreenshotQueue } from './queue';
import { DEFAULT_SCREENSHOT_CONFIG, ScreenshotService } from './service';
import { MemoryShotStore } from './store';

const SITE = 'tools.yudistira.dev';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const HTML = { accept: 'text/html' };
const WEBP = Buffer.from('RIFF....WEBPVP8 fake');
const publicResolver: Resolver = async () => [{ address: '93.184.216.34', family: 4 }];

describe('screenshots on the short-link routes', () => {
  let fixture: Fixture;
  let app: FastifyInstance;
  let repo: InMemoryShortLinkRepository;
  let store: MemoryShotStore;
  let queue: FakeScreenshotQueue;
  let service: UrlShortenerService;
  let clock: Date;

  beforeAll(async () => {
    fixture = await startFixture();
  });
  afterAll(async () => {
    await fixture.close();
  });

  const build = async (options: { screenshots?: boolean; config?: Partial<typeof DEFAULT_SCREENSHOT_CONFIG>; fetchEnabled?: boolean } = {}) => {
    repo = new InMemoryShortLinkRepository(() => clock);
    store = new MemoryShotStore();
    queue = new FakeScreenshotQueue();
    const previews = new PreviewService({
      config: { ...DEFAULT_PREVIEW_CONFIG, fetchEnabled: options.fetchEnabled ?? true, userAgent: 'RheaLinkPreview/1.0', pageTimeoutMs: 250, pageTotalTimeoutMs: 700, imageTimeoutMs: 250, imageTotalTimeoutMs: 700 },
      guard: async (url) => {
        if (new URL(url).port === String(fixture.port)) return;
        await validateShortLinkTarget(url, [SITE], publicResolver);
      },
      fetchOptions: fixture.fetchOptions,
      now: () => clock.getTime(),
    });
    service = new UrlShortenerService({
      repository: repo,
      siteHosts: [SITE],
      logger: silent,
      resolver: async () => [{ address: '93.184.216.34', family: 4 }],
      now: () => clock,
      previews,
      ...(options.screenshots === false
        ? {}
        : { screenshots: new ScreenshotService({ store, queue, config: { ...DEFAULT_SCREENSHOT_CONFIG, ...options.config }, now: () => clock.getTime() }) }),
    });
    app = await buildApp({ logger: false }, { urlShortener: { service, rateLimit: null } });
  };

  const add = (code: string, targetUrl: string, expiresAt: Date | null = null) =>
    repo.create({ code, targetUrl, ownerTokenHash: '0'.repeat(64), clientKey: '1'.repeat(64), expiresAt });
  const get = (url: string) => app.inject({ method: 'GET', url, headers: HTML });
  const shoot = (url: string, takenAt = clock.getTime(), state: 'ok' | 'challenge' = 'ok') => store.save(url, { state, takenAt, finalUrl: url, status: 200 }, WEBP);

  beforeEach(async () => {
    clock = new Date('2026-12-17T10:00:00.000Z');
    fixture.reset();
    await build();
  });
  afterEach(async () => {
    await app.close();
  });

  describe('queueing', () => {
    it('queues a screenshot when a link is created', async () => {
      const created = await service.create({ url: 'https://example.com/page', expiresIn: 'never' }, { clientKey: 'k'.repeat(64) });
      await service.idle();
      expect(created.code).toBeTruthy();
      // The preview fetch of an unreachable test host fails, which still leaves a page a browser may open.
      expect(queue.jobs).toEqual(['https://example.com/page']);
    });

    it('queues once for a burst of visits', async () => {
      await add('burst', fixture.url('/bare'));
      await Promise.all([get('/s/burst'), get('/s/burst'), get('/s/burst')]);
      await service.idle();
      expect(queue.jobs).toEqual([fixture.url('/bare')]);
      expect(jobIdFor(queue.jobs[0] ?? '')).toMatch(/^shot-/);
    });

    it('does not queue while the stored screenshot is fresh, and queues again when it is over an hour old', async () => {
      await add('fresh', fixture.url('/bare'));
      await shoot(fixture.url('/bare'), clock.getTime() - 10 * 60_000);
      await get('/s/fresh');
      await service.idle();
      expect(queue.jobs).toEqual([]);

      clock = new Date(clock.getTime() + 61 * 60_000);
      await get('/s/fresh');
      await service.idle();
      expect(queue.jobs).toEqual([fixture.url('/bare')]);
    });

    it('keeps showing the previous screenshot while a new one is queued', async () => {
      await add('stale', fixture.url('/bare'));
      await shoot(fixture.url('/bare'), clock.getTime() - 2 * 3600_000);
      const res = await get('/s/stale');
      await service.idle();
      expect(queue.jobs).toHaveLength(1);
      expect(res.body).toContain('/s/stale/screenshot');
      expect(res.body).toContain('Screenshot taken 2 hours ago by this site\u2019s server');
    });

    it('respects the hourly and queue-length caps', async () => {
      await build({ config: { hourlyCap: 1 } });
      await add('cap', fixture.url('/bare'));
      await store.countStart(clock.getTime());
      await get('/s/cap');
      await service.idle();
      expect(queue.jobs).toEqual([]);

      await build({ config: { queueMax: 1 } });
      queue.extraPending = 1;
      await add('qmax', fixture.url('/bare'));
      await get('/s/qmax');
      await service.idle();
      expect(queue.jobs).toEqual([]);
    });

    it('never queues a download, a PDF, a destination that is now private, or an expired or deleted link', async () => {
      await add('zip', fixture.url('/file.zip'));
      await add('pdf', fixture.url('/doc.pdf'));
      await add('moved', 'https://moved.example.com/');
      await add('old', fixture.url('/bare'), new Date(clock.getTime() - 1000));
      for (const code of ['zip', 'pdf', 'old', 'gone']) await get(`/s/${code}`);
      // A destination that now resolves to a private address is the 4.8 hard stop.
      const movedService = new UrlShortenerService({
        repository: repo,
        siteHosts: [SITE],
        logger: silent,
        resolver: async () => [{ address: '10.0.0.5', family: 4 }],
        now: () => clock,
        screenshots: new ScreenshotService({ store, queue, config: DEFAULT_SCREENSHOT_CONFIG, now: () => clock.getTime() }),
      });
      await movedService.getPreview('moved');
      await Promise.all([service.idle(), movedService.idle()]);
      expect(queue.jobs).toEqual([]);
    });

    it('queues nothing when no worker is running, and the page still works', async () => {
      queue.worker = false;
      await add('nowork', fixture.url('/bare'));
      const res = await get('/s/nowork');
      await service.idle();
      expect(res.statusCode).toBe(200);
      expect(queue.jobs).toEqual([]);
    });
  });

  describe('GET /s/:code/screenshot', () => {
    it('serves the stored WebP with a short private cache', async () => {
      await add('shot', fixture.url('/bare'));
      await shoot(fixture.url('/bare'));
      const res = await app.inject({ method: 'GET', url: '/s/shot/screenshot' });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('image/webp');
      expect(res.headers['cache-control']).toBe('private, max-age=300');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.rawPayload.equals(WEBP)).toBe(true);
    });

    it('is 404 when there is none, or only a challenge', async () => {
      await add('none', fixture.url('/bare'));
      expect((await app.inject({ method: 'GET', url: '/s/none/screenshot' })).statusCode).toBe(404);
      await shoot(fixture.url('/bare'), clock.getTime(), 'challenge');
      expect((await app.inject({ method: 'GET', url: '/s/none/screenshot' })).statusCode).toBe(404);
    });

    it('answers 410 for an expired link, 404 for a deleted or unknown one, and keeps the /s/ headers', async () => {
      await add('old', fixture.url('/bare'), new Date(clock.getTime() - 1000));
      await shoot(fixture.url('/bare'));
      const expired = await app.inject({ method: 'GET', url: '/s/old/screenshot', headers: HTML });
      expect(expired.statusCode).toBe(410);
      expect(expired.headers['cache-control']).toBe('no-store');
      expect((await app.inject({ method: 'GET', url: '/s/nope-xx/screenshot' })).statusCode).toBe(404);
    });

    it('is 404 with the flag off, however much is stored', async () => {
      await build({ screenshots: false });
      await add('off', fixture.url('/bare'));
      await shoot(fixture.url('/bare'));
      expect((await app.inject({ method: 'GET', url: '/s/off/screenshot' })).statusCode).toBe(404);
    });

    it('has its own rate limit like the other /s/ routes', async () => {
      await app.close();
      repo = new InMemoryShortLinkRepository(() => clock);
      app = await buildApp({ logger: false }, { urlShortener: { service, rateLimit: { create: 10, manage: 10, redirect: 2, windowMs: 60_000 } } });
      const codes = [200, 200, 429].map(() => 0);
      for (let i = 0; i < codes.length; i += 1) codes[i] = (await app.inject({ method: 'GET', url: '/s/nope-xx/screenshot' })).statusCode;
      expect(codes).toEqual([404, 404, 429]);
    });
  });

  describe('the preview page', () => {
    it('shows the screenshot first with alt text and an age caption (as text)', async () => {
      await add('page', fixture.url('/ok'));
      await shoot(fixture.url('/ok'), clock.getTime() - 12 * 60_000);
      const body = (await get('/s/page')).body;
      const shotAt = body.indexOf('/s/page/screenshot');
      expect(shotAt).toBeGreaterThan(-1);
      expect(body).toContain('alt="Screenshot of site.fixture.org:');
      expect(body).toContain('<figcaption class="shotcap">Screenshot taken 12 min ago by this site\u2019s server</figcaption>');
      // The screenshot comes before the destination's own image and the title; the own image is not shown twice.
      expect(shotAt).toBeLessThan(body.indexOf('class="ptitle"'));
      expect(body).not.toContain('src="/s/page/image"');
    });

    it('falls back to the destination\u2019s own image when there is no usable screenshot', async () => {
      await add('own', fixture.url('/ok'));
      let body = (await get('/s/own')).body;
      expect(body).toContain('src="/s/own/image"');
      expect(body).not.toContain('/s/own/screenshot');
      await shoot(fixture.url('/ok'), clock.getTime(), 'challenge');
      body = (await get('/s/own')).body;
      expect(body).toContain('src="/s/own/image"');
      expect(body).not.toContain('/s/own/screenshot');
    });

    it('shows no image when there is neither', async () => {
      await add('noimg', fixture.url('/bare'));
      const body = (await get('/s/noimg')).body;
      expect(body).not.toContain('<img');
      expect(body).not.toContain('<figcaption');
    });

    it('keeps the destination\u2019s own og:image for chat unfurls, and uses the screenshot only to fill the gap', async () => {
      await add('unf1', fixture.url('/ok'));
      await shoot(fixture.url('/ok'));
      expect((await get('/s/unf1')).body).toContain(`<meta property="og:image" content="https://${SITE}/s/unf1/image">`);
      await add('unf2', fixture.url('/bare'));
      await shoot(fixture.url('/bare'));
      expect((await get('/s/unf2')).body).toContain(`<meta property="og:image" content="https://${SITE}/s/unf2/screenshot">`);
    });

    it('is byte-for-byte the Batch 4.8 page when the flag is off, with a stored screenshot or not', async () => {
      await add('same', fixture.url('/ok'));
      const on = (await get('/s/same')).body;
      await build({ screenshots: false });
      await add('same', fixture.url('/ok'));
      await shoot(fixture.url('/ok'));
      const off = (await get('/s/same')).body;
      expect(off).toBe(on);
      expect(off).not.toContain('screenshot');
    });

    it('behaves as 4.8 when Redis fails, without an error', async () => {
      store.getRecord = async () => Promise.reject(new Error('redis down'));
      store.hasFailed = async () => Promise.reject(new Error('redis down'));
      await add('redis', fixture.url('/ok'));
      const res = await get('/s/redis');
      await service.idle();
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('src="/s/redis/image"');
    });

    it('uses the same CSP as Batch 4.8 (img-src self already covers the screenshot)', async () => {
      await add('csp', fixture.url('/ok'));
      await shoot(fixture.url('/ok'));
      const csp = String((await get('/s/csp')).headers['content-security-policy']);
      expect(csp).toContain("img-src 'self'");
      expect(csp).not.toContain('unsafe-inline');
    });
  });
});
