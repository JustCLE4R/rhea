import { createHash } from 'node:crypto';
import { API_BASE_PATH } from '@rhea/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import { errorPageContent, escapeHtml, renderShortLinkErrorPage, SHORT_LINK_PAGE_CSP } from './error-page';
import { InMemoryShortLinkRepository } from './repository';
import type { UrlShortenerRateLimits } from './routes';
import { UrlShortenerService } from './service';

const HTML = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
const silentLogger = { info: () => undefined, warn: () => undefined, error: () => undefined };
const sha = (text: string) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

describe('renderShortLinkErrorPage', () => {
  it('escapes the requested path and truncates long ones', () => {
    const html = renderShortLinkErrorPage({ status: 404, code: 'LINK_NOT_FOUND', path: '/s/<img src=x onerror=alert(1)>' });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    const long = renderShortLinkErrorPage({ status: 404, code: 'LINK_NOT_FOUND', path: `/s/${'a'.repeat(200)}` });
    expect(long).toContain('…</code>');
  });

  it('allows exactly its own inline style and script through CSP hashes', () => {
    const html = renderShortLinkErrorPage({ status: 404, code: 'LINK_NOT_FOUND', path: '/s/test' });
    const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? '';
    expect(SHORT_LINK_PAGE_CSP).toContain(`style-src ${sha(style)}`);
    expect(SHORT_LINK_PAGE_CSP).toContain(`script-src ${sha(script)}`);
    expect(SHORT_LINK_PAGE_CSP).toContain("default-src 'none'");
    expect(SHORT_LINK_PAGE_CSP).not.toContain('unsafe-inline');
    // No external resources and no inline style attributes (those would need 'unsafe-hashes').
    expect(html).not.toMatch(/\b(src|href)="https?:/);
    expect(html).not.toMatch(/\sstyle="/);
  });

  it('has copy for each failure and sensible fallbacks', () => {
    expect(errorPageContent('LINK_EXPIRED', 410).title).toBe('This short link has expired');
    expect(errorPageContent('RATE_LIMITED', 429).eyebrow).toContain('429');
    expect(errorPageContent('UNKNOWN', 404).title).toBe('This short link leads nowhere');
    expect(errorPageContent('UNKNOWN', 502).title).toBe('Something went wrong');
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });
});

describe('/s/* error pages over HTTP', () => {
  let app: FastifyInstance;
  let clock: Date;

  const build = async (rateLimit: UrlShortenerRateLimits | null = null, enabled = true) => {
    const service = enabled
      ? new UrlShortenerService({
          repository: new InMemoryShortLinkRepository(() => clock),
          siteHosts: ['tools.yudistira.dev'],
          logger: silentLogger,
          resolver: async () => [{ address: '93.184.216.34', family: 4 }],
          now: () => clock,
        })
      : null;
    app = await buildApp({ logger: false }, { urlShortener: { service, rateLimit } });
  };
  const create = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: `${API_BASE_PATH}/url-shortener/links`, payload });

  beforeEach(async () => {
    clock = new Date('2026-12-02T10:00:00.000Z');
    await build();
  });
  afterEach(async () => {
    await app.close();
  });

  it('serves a themed 404 page to browsers and problem+json to API clients', async () => {
    const page = await app.inject({ method: 'GET', url: '/s/test', headers: HTML });
    expect(page.statusCode).toBe(404);
    expect(page.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(page.headers['content-security-policy']).toBe(SHORT_LINK_PAGE_CSP);
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['referrer-policy']).toBe('no-referrer');
    expect(page.body).toContain('This short link leads nowhere');
    expect(page.body).toContain('<code>/s/test</code>');
    expect(page.body).toContain('href="/tools/url-shortener"');

    const api = await app.inject({ method: 'GET', url: '/s/test', headers: { accept: 'application/json' } });
    expect(api.statusCode).toBe(404);
    expect(api.headers['content-type']).toContain('application/problem+json');
    expect(api.json()).toMatchObject({ code: 'LINK_NOT_FOUND' });
    expect((await app.inject({ method: 'GET', url: '/s/test' })).json()).toMatchObject({ code: 'LINK_NOT_FOUND' });
  });

  it('shows the expired page (410) and keeps redirects working for live links', async () => {
    await create({ url: 'https://example.com/', alias: 'soon', expiresIn: '1h' });
    const live = await app.inject({ method: 'GET', url: '/s/soon/go', headers: HTML });
    expect(live.statusCode).toBe(302);
    expect(live.headers.location).toBe('https://example.com/');
    expect(live.headers['content-security-policy']).toBe(SHORT_LINK_PAGE_CSP);
    expect((await app.inject({ method: 'GET', url: '/s/soon', headers: HTML })).statusCode).toBe(200);

    clock = new Date('2026-12-02T12:00:00.000Z');
    const gone = await app.inject({ method: 'GET', url: '/s/soon', headers: HTML });
    expect(gone.statusCode).toBe(410);
    expect(gone.body).toContain('This short link has expired');
  });

  it('covers /s/ and nested paths with the same 404 page', async () => {
    for (const url of ['/s/', '/s/a/b']) {
      const res = await app.inject({ method: 'GET', url, headers: HTML });
      expect(res.statusCode, url).toBe(404);
      expect(res.body, url).toContain('This short link leads nowhere');
    }
    expect((await app.inject({ method: 'GET', url: '/s/a/b' })).json()).toMatchObject({ code: 'LINK_NOT_FOUND' });
  });

  it('renders the paused (503) and rate-limit (429) pages', async () => {
    await app.close();
    await build(null, false);
    const paused = await app.inject({ method: 'GET', url: '/s/test', headers: HTML });
    expect(paused.statusCode).toBe(503);
    expect(paused.body).toContain('Short links are paused');

    await app.close();
    await build({ create: 10, manage: 10, redirect: 1, windowMs: 60_000 });
    await app.inject({ method: 'GET', url: '/s/test', headers: HTML });
    const limited = await app.inject({ method: 'GET', url: '/s/test', headers: HTML });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect(limited.body).toContain('Slow down a little');
  });
});
