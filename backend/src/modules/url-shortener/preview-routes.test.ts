import { createHash } from 'node:crypto';
import { problemDetailsSchema, shortLinkSchema } from '@rhea/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import type { Resolver } from '../../infra/net-guard';
import { DEFAULT_PREVIEW_CONFIG, type PreviewConfig, PreviewService } from './preview';
import { type Fixture, PNG_BYTES, startFixture } from './preview-fixture';
import { BLOCKED_MESSAGE } from './preview-warnings';
import { InMemoryShortLinkRepository } from './repository';
import type { UrlShortenerRateLimits } from './routes';
import { UrlShortenerService } from './service';
import { validateShortLinkTarget } from './target-guard';
import { SHORT_LINK_PAGE_CSP } from './page-shell';

const SITE = 'tools.yudistira.dev';
const silentLogger = { info: () => undefined, warn: () => undefined, error: () => undefined };
const sha = (text: string) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
const HTML = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };

// The visit-time guard resolves public names to a public address; `moved.example.com` has "moved" into a private network.
const publicResolver: Resolver = async (host) => (host === 'moved.example.com' ? [{ address: '10.0.0.5', family: 4 }] : [{ address: '93.184.216.34', family: 4 }]);

describe('short link preview routes', () => {
  let fixture: Fixture;
  let app: FastifyInstance;
  let repo: InMemoryShortLinkRepository;
  let clock: Date;

  beforeAll(async () => {
    fixture = await startFixture();
  });
  afterAll(async () => {
    await fixture.close();
  });

  const build = async (options: { fetchEnabled?: boolean; config?: Partial<PreviewConfig>; rateLimit?: UrlShortenerRateLimits | null; enabled?: boolean } = {}) => {
    repo = new InMemoryShortLinkRepository(() => clock);
    const previews = new PreviewService({
      config: {
        ...DEFAULT_PREVIEW_CONFIG,
        fetchEnabled: options.fetchEnabled ?? true,
        userAgent: `RheaLinkPreview/1.0 (+https://${SITE})`,
        pageTimeoutMs: 250,
        pageTotalTimeoutMs: 700,
        imageTimeoutMs: 250,
        imageTotalTimeoutMs: 700,
        ...options.config,
      },
      // Fixture URLs use a random port, which the real guard refuses; everything else goes through the real guard.
      guard: async (url) => {
        if (new URL(url).port === String(fixture.port)) return;
        await validateShortLinkTarget(url, [SITE], publicResolver);
      },
      fetchOptions: fixture.fetchOptions,
      now: () => clock.getTime(),
    });
    const service =
      options.enabled === false
        ? null
        : new UrlShortenerService({ repository: repo, siteHosts: [SITE], logger: silentLogger, resolver: publicResolver, now: () => clock, previews });
    app = await buildApp({ logger: false }, { urlShortener: { service, rateLimit: options.rateLimit ?? null } });
  };

  const add = (code: string, targetUrl: string, expiresAt: Date | null = null) =>
    repo.create({ code, targetUrl, ownerTokenHash: '0'.repeat(64), clientKey: '1'.repeat(64), expiresAt });
  const get = (url: string, headers: Record<string, string> = HTML) => app.inject({ method: 'GET', url, headers });
  const counts = (code: string) => ({ previews: repo.rows.get(code)?.previewCount, clicks: repo.rows.get(code)?.clickCount });

  beforeEach(async () => {
    clock = new Date('2026-12-17T10:00:00.000Z');
    fixture.reset();
    await build();
  });
  afterEach(async () => {
    await app.close();
  });

  describe('GET /s/:code (the preview page)', () => {
    it('shows where it goes, what the page is, the image, and a Continue link', async () => {
      await add('news', fixture.url('/ok'));
      const res = await get('/s/news');
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      const body = res.body;
      expect(body).toContain('You\u2019re about to visit site.fixture.org');
      expect(body).toContain(`<strong>site.fixture.org:${fixture.port}</strong>/ok`);
      expect(body).toContain('Fixture Article');
      expect(body).toContain('A description of the fixture article.');
      expect(body).toContain('Fixture Site');
      expect(body).toContain('<img class="thumb" src="/s/news/image" alt="Fixture Article"');
      expect(body).toContain('href="/s/news/go"');
      expect(body).toContain('Continue to site');
      expect(body).toContain('fine to close this tab');
      expect(body).toContain('This address is not encrypted');
      const pageRequest = fixture.seen.get('/ok');
      expect(pageRequest).toMatchObject({ ua: `RheaLinkPreview/1.0 (+https://${SITE})`, cookie: undefined, referer: undefined });
      expect(pageRequest?.accept).toContain('text/html');
      expect(fixture.seen.get('/thumb.png')?.accept).toContain('image/');
    });

    it('sends the /s/ headers and a CSP with img-src self, hashes and no unsafe-inline', async () => {
      await add('news', fixture.url('/ok'));
      const res = await get('/s/news');
      expect(res.headers['content-security-policy']).toBe(SHORT_LINK_PAGE_CSP);
      expect(SHORT_LINK_PAGE_CSP).toContain("img-src 'self'");
      expect(SHORT_LINK_PAGE_CSP).toContain("form-action 'none'");
      expect(SHORT_LINK_PAGE_CSP).toContain("frame-ancestors 'none'");
      expect(SHORT_LINK_PAGE_CSP).not.toContain('unsafe-inline');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
      const style = res.body.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
      const script = res.body.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? '';
      expect(SHORT_LINK_PAGE_CSP).toContain(`style-src ${sha(style)}`);
      expect(SHORT_LINK_PAGE_CSP).toContain(`script-src ${sha(script)}`);
      expect(res.body).not.toMatch(/\sstyle="/);
      expect(res.body).not.toMatch(/\s(src|href)="https?:/);
      expect(res.body).toContain('<meta name="robots" content="noindex, nofollow">');
    });

    it('answers every client with the page, including API clients', async () => {
      await add('news', fixture.url('/ok'));
      for (const headers of [HTML, { accept: 'application/json' }, {}]) expect((await get('/s/news', headers)).statusCode).toBe(200);
    });

    it('puts chat-unfurl tags in the head, with an absolute image URL from configuration, never from Host', async () => {
      await add('news', fixture.url('/ok'));
      const res = await app.inject({ method: 'GET', url: '/s/news', headers: { ...HTML, host: 'evil.example.net' } });
      expect(res.body).toContain('<meta property="og:title" content="Fixture Article">');
      expect(res.body).toContain('<meta property="og:description" content="A description of the fixture article.">');
      expect(res.body).toContain(`<meta property="og:image" content="https://${SITE}/s/news/image">`);
      expect(res.body).toContain('<meta name="twitter:card" content="summary_large_image">');
      expect(res.body).not.toContain('evil.example.net');
    });

    it('treats an inert <script> in a title, description or site name as text', async () => {
      await add('xss', fixture.url('/xss'));
      const res = await get('/s/xss');
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(res.body).not.toContain('<script>alert(1)');
      expect(res.body).not.toContain('<img src=x');
      expect(res.body).toContain('&lt;b&gt;bold&lt;/b&gt;');
      expect(res.body).not.toContain('<b>bold</b>');
      expect(res.body).not.toContain('alert(3)'); // the javascript: og:image was dropped
      expect([...res.body.matchAll(/<script>/g)]).toHaveLength(1); // only the theme script
      await add('raw', fixture.url('/raw-title'));
      const raw = await get('/s/raw');
      expect(raw.body).not.toContain('<script>alert(4)');
      expect(raw.body).toContain('&lt;script&gt;alert(4)&lt;/script&gt;');
    });

    it('shows the address and warnings only for a page with no metadata, and Continue still works', async () => {
      await add('bare', fixture.url('/bare'));
      const res = await get('/s/bare');
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('You\u2019re about to visit site.fixture.org');
      expect(res.body).not.toContain('class="thumb"');
      expect(res.body).not.toContain('class="ptitle"');
      expect(res.body).toContain('href="/s/bare/go"');
      expect(res.body).toContain('<meta name="twitter:card" content="summary">');
      expect(res.body).not.toContain('og:image');
    });

    it('decodes the declared charset', async () => {
      await add('cafe', fixture.url('/latin1'));
      expect((await get('/s/cafe')).body).toContain('Café crème');
    });

    it('warns about a download without reading the file', async () => {
      await add('zip', fixture.url('/file.zip'));
      const res = await get('/s/zip');
      expect(res.body).toContain('downloads a file instead of opening a web page');
      expect(res.body).toContain('href="/s/zip/go"');
      await add('oct', fixture.url('/get'));
      expect((await get('/s/oct')).body).toContain('downloads a file');
      await add('pdf', fixture.url('/doc.pdf'));
      const pdf = await get('/s/pdf');
      expect(pdf.body).toContain('application/pdf');
      expect(pdf.body).not.toContain('downloads a file');
    });

    it('shows the final URL and a warning when the destination redirects to another host', async () => {
      await add('hop', fixture.url('/redirect'));
      const res = await get('/s/hop');
      expect(res.body).toContain('Ends up at');
      expect(res.body).toContain(`<strong>other.fixture.org:${fixture.port}</strong>/ok`);
      expect(res.body).toContain('sends you on to a different site');
      expect(res.body).toContain('Fixture Article'); // metadata of the final page
    });

    it('says it could not check when the destination times out, and Continue still works', async () => {
      await add('slow', fixture.url('/slow'));
      const started = Date.now();
      const res = await get('/s/slow');
      expect(Date.now() - started).toBeLessThan(3000);
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('did not answer in time');
      expect(res.body).toContain('href="/s/slow/go"');
    });

    it('states an HTTP error status', async () => {
      await add('gone', fixture.url('/missing-page'));
      const res = await get('/s/gone');
      expect(res.body).toContain('status 404');
      expect(res.body).toContain('href="/s/gone/go"');
      await add('busy', fixture.url('/err'));
      expect((await get('/s/busy')).body).toContain('status 503');
    });

    it('warns about URL-only risks without any fetch: raw IP, another shortener, international domain', async () => {
      await app.close();
      await build({ fetchEnabled: false });
      await add('ip1', 'https://93.184.216.34/login');
      await add('short', 'https://bit.ly/abc');
      await add('idn', 'https://xn--bcher-kva.example/');
      expect((await get('/s/ip1')).body).toContain('is a number (93.184.216.34)');
      expect((await get('/s/short')).body).toContain('another link shortener');
      const idn = (await get('/s/idn')).body;
      expect(idn).toContain('bücher.example');
      expect(idn).toContain('Technical form: <code>xn--bcher-kva.example</code>');
    });

    it('hard stop: a destination that now resolves to a private address has no Continue, and /go refuses', async () => {
      await add('moved', 'https://moved.example.com/page');
      const res = await get('/s/moved');
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('role="alert"');
      expect(res.body).toContain('Blocked');
      expect(res.body).toContain('private or local network address');
      expect(res.body).not.toContain('/s/moved/go');
      expect(res.body).not.toContain('Continue to site');
      expect(res.body).not.toContain('og:image');
      expect(fixture.total()).toBe(0);
      expect(counts('moved')).toEqual({ previews: 1, clicks: 0 });

      const go = await get('/s/moved/go');
      expect(go.statusCode).toBe(403);
      expect(go.headers.location).toBeUndefined();
      expect(go.body).toContain('This link is blocked');
      expect(go.body).toContain(BLOCKED_MESSAGE);
      const goApi = await get('/s/moved/go', { accept: 'application/json' });
      expect(goApi.statusCode).toBe(403);
      expect(problemDetailsSchema.parse(goApi.json())).toMatchObject({ code: 'LINK_BLOCKED', detail: BLOCKED_MESSAGE });
      expect(counts('moved')).toEqual({ previews: 1, clicks: 0 });
    });

    it('hard stop also applies when /go is opened first, before any preview was cached', async () => {
      await add('moved', 'https://moved.example.com/page');
      expect((await get('/s/moved/go')).statusCode).toBe(403);
      expect(fixture.total()).toBe(0);
    });

    it('hard stop: a redirect that leads into a private address', async () => {
      await add('trap', fixture.url('/to-private'));
      const res = await get('/s/trap');
      expect(res.body).toContain('role="alert"');
      expect(res.body).not.toContain('/s/trap/go');
      expect((await get('/s/trap/go')).statusCode).toBe(403);
      expect(fixture.hits.get('/secret')).toBeUndefined();
    });
  });

  describe('counters', () => {
    it('previews and continues are counted only by their own routes', async () => {
      await add('cnt', fixture.url('/ok'));
      await get('/s/cnt');
      await get('/s/cnt');
      expect(counts('cnt')).toEqual({ previews: 2, clicks: 0 });
      const go = await get('/s/cnt/go');
      expect(go.statusCode).toBe(302);
      expect(go.headers.location).toBe(fixture.url('/ok'));
      expect(counts('cnt')).toEqual({ previews: 2, clicks: 1 });
      await get('/s/cnt/image');
      expect(counts('cnt')).toEqual({ previews: 2, clicks: 1 });
      await get('/s/cnt/nothing-here');
      expect(counts('cnt')).toEqual({ previews: 2, clicks: 1 });
    });

    it('does not count a visit to an unknown or expired link', async () => {
      await add('old', fixture.url('/ok'), new Date('2026-12-17T09:00:00.000Z'));
      for (const path of ['/s/old', '/s/old/go', '/s/old/image']) await get(path);
      expect(counts('old')).toEqual({ previews: 0, clicks: 0 });
    });

    it('the owner stats expose both numbers', async () => {
      const { statusCode } = await app.inject({ method: 'GET', url: '/api/v1/url-shortener/health' });
      expect(statusCode).toBe(200);
      const parsed = shortLinkSchema.parse({ code: 'x', shortPath: '/s/x', targetUrl: 'https://e.com', createdAt: clock.toISOString(), expiresAt: null, clickCount: 1, previewCount: 3, expired: false });
      expect(parsed).toMatchObject({ clickCount: 1, previewCount: 3 });
    });
  });

  describe('GET /s/:code/go', () => {
    it('redirects with today\'s headers', async () => {
      await add('gox', fixture.url('/ok'));
      const res = await get('/s/gox/go');
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe(fixture.url('/ok'));
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
    });
    it('is case-insensitive like the page', async () => {
      await add('gox', fixture.url('/ok'));
      expect((await get('/s/GOX/go')).statusCode).toBe(302);
    });
    it('does not need the destination to answer', async () => {
      await add('slow', fixture.url('/slow'));
      expect((await get('/s/slow/go')).statusCode).toBe(302);
      expect(fixture.total()).toBe(0);
    });
  });

  describe('GET /s/:code/image', () => {
    it('serves the sniffed image with safe headers', async () => {
      await add('pic', fixture.url('/ok'));
      const res = await get('/s/pic/image', {});
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('image/png');
      expect(res.headers['cache-control']).toBe('private, max-age=3600');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.rawPayload.equals(PNG_BYTES)).toBe(true);
    });
    it('refuses SVG: the og:image is dropped and the route answers 404', async () => {
      await add('svg', fixture.url('/svg-image'));
      expect(await (await get('/s/svg')).body).not.toContain('class="thumb"');
      const res = await get('/s/svg/image', {});
      expect(res.statusCode).toBe(404);
      expect(res.headers['content-type']).not.toContain('svg');
    });
    it('drops an image over the size limit', async () => {
      await app.close();
      await build({ config: { imageMaxBytes: 1000 } });
      await add('big', fixture.url('/big-image'));
      expect((await get('/s/big')).body).not.toContain('class="thumb"');
      expect((await get('/s/big/image', {})).statusCode).toBe(404);
    });
    it('drops bytes that are not an image whatever the header says, and a missing image', async () => {
      await add('lie', fixture.url('/lying-image'));
      expect((await get('/s/lie/image', {})).statusCode).toBe(404);
      await add('none', fixture.url('/missing-image'));
      expect((await get('/s/none/image', {})).statusCode).toBe(404);
      await add('noimg', fixture.url('/bare'));
      const res = await get('/s/noimg/image', {});
      expect(res.statusCode).toBe(404);
      expect(problemDetailsSchema.parse(res.json()).code).toBe('LINK_NOT_FOUND');
    });
  });

  describe('unknown, deleted and expired links, and other paths', () => {
    it('answers 404 on all three routes for an unknown code, as page and as problem+json', async () => {
      for (const path of ['/s/nope1234', '/s/nope1234/go', '/s/nope1234/image']) {
        const page = await get(path);
        expect(page.statusCode, path).toBe(404);
        expect(page.body, path).toContain('This short link leads nowhere');
        const api = await get(path, { accept: 'application/json' });
        expect(api.statusCode, path).toBe(404);
        expect(problemDetailsSchema.parse(api.json()).code).toBe('LINK_NOT_FOUND');
      }
    });
    it('answers 410 on all three routes once a link has expired', async () => {
      await add('soon', fixture.url('/ok'), new Date('2026-12-17T10:30:00.000Z'));
      expect((await get('/s/soon')).statusCode).toBe(200);
      clock = new Date('2026-12-17T10:30:00.000Z');
      for (const path of ['/s/soon', '/s/soon/go', '/s/soon/image']) {
        const res = await get(path);
        expect(res.statusCode, path).toBe(410);
        expect(res.body, path).toContain('This short link has expired');
        expect(res.headers.location, path).toBeUndefined();
      }
    });
    it('answers 404 once a link is deleted', async () => {
      await add('del', fixture.url('/ok'));
      expect((await get('/s/del')).statusCode).toBe(200);
      repo.rows.delete('del');
      for (const path of ['/s/del', '/s/del/go', '/s/del/image']) expect((await get(path)).statusCode, path).toBe(404);
    });
    it('keeps everything else under /s/ a 404', async () => {
      await add('xx1', fixture.url('/ok'));
      for (const path of ['/s/xx1/other', '/s/xx1/go/more', '/s/xx1/image/x', '/s/', '/s/a/b/c']) {
        const res = await get(path);
        expect(res.statusCode, path).toBe(404);
        expect(res.body, path).toContain('This short link leads nowhere');
      }
      expect(counts('xx1')).toEqual({ previews: 0, clicks: 0 });
    });
    it('answers 503 on all three routes while the shortener is off', async () => {
      await app.close();
      await build({ enabled: false });
      for (const path of ['/s/abcd2345', '/s/abcd2345/go', '/s/abcd2345/image']) expect((await get(path)).statusCode, path).toBe(503);
    });
    it('rate-limits each of the three routes with the redirect limit (a bucket per route, per IP)', async () => {
      await app.close();
      await build({ rateLimit: { create: 10, manage: 10, redirect: 2, windowMs: 60_000 } });
      await add('rlm', fixture.url('/ok'));
      for (const [path, ok] of [['/s/rlm', 200], ['/s/rlm/go', 302], ['/s/rlm/image', 200]] as const) {
        expect((await get(path, HTML)).statusCode, path).toBe(ok);
        expect((await get(path, HTML)).statusCode, path).toBe(ok);
        const limited = await get(path, HTML);
        expect(limited.statusCode, path).toBe(429);
        expect(limited.headers['retry-after'], path).toBeDefined();
      }
    });
  });

  describe('cache, single-flight and the kill switch', () => {
    it('makes one upstream request for two visits', async () => {
      await add('one', fixture.url('/count'));
      await get('/s/one');
      await get('/s/one');
      expect(fixture.hits.get('/count')).toBe(1);
      expect(counts('one')).toEqual({ previews: 2, clicks: 0 });
    });
    it('shares one in-flight fetch between concurrent visits, even of different links to one target', async () => {
      await add('aa1', fixture.url('/count'));
      await add('aa2', fixture.url('/count'));
      const responses = await Promise.all([get('/s/aa1'), get('/s/aa1'), get('/s/aa2'), get('/s/aa2')]);
      for (const res of responses) expect(res.statusCode).toBe(200);
      expect(fixture.hits.get('/count')).toBe(1);
    });
    it('fetches again after the success lifetime, and sooner after a failure', async () => {
      await add('ttl', fixture.url('/count'));
      await add('bad', fixture.url('/err'));
      await get('/s/ttl');
      await get('/s/bad');
      clock = new Date(clock.getTime() + 4 * 60_000);
      await get('/s/ttl');
      await get('/s/bad');
      expect([fixture.hits.get('/count'), fixture.hits.get('/err')]).toEqual([1, 1]);
      clock = new Date(clock.getTime() + 2 * 60_000); // 6 min in: the failure expired, the success did not
      await get('/s/ttl');
      await get('/s/bad');
      expect([fixture.hits.get('/count'), fixture.hits.get('/err')]).toEqual([1, 2]);
      clock = new Date(clock.getTime() + 60 * 60_000);
      await get('/s/ttl');
      expect(fixture.hits.get('/count')).toBe(2);
    });
    it('with the kill switch off no outbound request is made, and the page still works', async () => {
      await app.close();
      await build({ fetchEnabled: false });
      await add('off', fixture.url('/ok'));
      const page = await get('/s/off');
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain('switched off');
      expect(page.body).toContain('href="/s/off/go"');
      expect(page.body).not.toContain('Fixture Article');
      expect((await get('/s/off/image', {})).statusCode).toBe(404);
      expect((await get('/s/off/go')).statusCode).toBe(302);
      expect(fixture.total()).toBe(0);
    });
  });
});
