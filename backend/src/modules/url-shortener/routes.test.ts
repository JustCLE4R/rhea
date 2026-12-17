import {
  API_BASE_PATH,
  createShortLinkResponseSchema,
  deleteShortLinkResponseSchema,
  problemDetailsSchema,
  shortLinkSchema,
  urlShortenerHealthSchema,
} from '@rhea/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import type { Resolver } from '../../infra/net-guard';
import { InMemoryShortLinkRepository } from './repository';
import type { UrlShortenerRateLimits } from './routes';
import { normalizeCode, randomShortCode, UrlShortenerService } from './service';

const BASE = `${API_BASE_PATH}/url-shortener`;
const resolver: Resolver = async () => [{ address: '93.184.216.34', family: 4 }];
const silentLogger = { info: () => undefined, warn: () => undefined, error: () => undefined };

describe('url shortener HTTP API', () => {
  let app: FastifyInstance;
  let repo: InMemoryShortLinkRepository;
  let clock: Date;
  let codes: string[];

  const build = async (rateLimit: UrlShortenerRateLimits | null = null, enabled = true) => {
    repo = new InMemoryShortLinkRepository(() => clock);
    const service = enabled
      ? new UrlShortenerService({
          repository: repo,
          siteHosts: ['tools.yudistira.dev'],
          logger: silentLogger,
          resolver,
          now: () => clock,
          generateCode: () => codes.shift() ?? randomShortCode(),
        })
      : null;
    app = await buildApp({ logger: false }, { urlShortener: { service, rateLimit } });
  };

  const create = (body: unknown) => app.inject({ method: 'POST', url: `${BASE}/links`, payload: body as Record<string, unknown> });

  beforeEach(async () => {
    clock = new Date('2026-12-02T10:00:00.000Z');
    codes = [];
    await build();
  });
  afterEach(async () => {
    await app.close();
  });

  it('reports health', async () => {
    const res = await app.inject({ method: 'GET', url: `${BASE}/health` });
    expect(urlShortenerHealthSchema.parse(res.json()).status).toBe('ok');
  });

  it('creates a random-code link, stores only the token hash, and redirects with 302', async () => {
    codes = ['abcd2345'];
    const res = await create({ url: 'https://example.com/page?x=1' });
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const link = createShortLinkResponseSchema.parse(res.json());
    expect(link).toMatchObject({ code: 'abcd2345', shortPath: '/s/abcd2345', targetUrl: 'https://example.com/page?x=1', expiresAt: null, clickCount: 0, previewCount: 0, expired: false });
    expect(link.ownerToken.length).toBeGreaterThanOrEqual(32);
    const row = repo.rows.get('abcd2345');
    expect(row?.ownerTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.ownerTokenHash).not.toContain(link.ownerToken);
    expect(row?.clientKey).toMatch(/^[0-9a-f]{64}$/);

    const redirect = await app.inject({ method: 'GET', url: '/s/abcd2345/go' });
    expect(redirect.statusCode).toBe(302);
    expect(redirect.headers.location).toBe('https://example.com/page?x=1');
    expect(redirect.headers['referrer-policy']).toBe('no-referrer');
    expect(redirect.headers['cache-control']).toBe('no-store');
    expect(repo.rows.get('abcd2345')?.clickCount).toBe(1);

    // Codes are case-insensitive.
    expect((await app.inject({ method: 'GET', url: '/s/ABCD2345/go' })).statusCode).toBe(302);
    expect(repo.rows.get('abcd2345')?.clickCount).toBe(2);
  });

  it('retries on random-code collisions', async () => {
    codes = ['taken111', 'taken111', 'fresh222'];
    expect((await create({ url: 'https://example.com/a' })).statusCode).toBe(201);
    const second = await create({ url: 'https://example.com/b' });
    expect(createShortLinkResponseSchema.parse(second.json()).code).toBe('fresh222');
  });

  it('supports custom aliases (normalized to lowercase) and rejects taken or invalid ones', async () => {
    const res = await create({ url: 'https://example.com', alias: '  My-Launch ' });
    expect(createShortLinkResponseSchema.parse(res.json()).code).toBe('my-launch');

    const dup = await create({ url: 'https://example.com/other', alias: 'MY-LAUNCH' });
    expect(dup.statusCode).toBe(409);
    expect(problemDetailsSchema.parse(dup.json()).code).toBe('ALIAS_TAKEN');

    for (const alias of ['ab', '-abc', 'abc-', 'a--b', 'has space', 'émoji', 'x'.repeat(33)]) {
      const bad = await create({ url: 'https://example.com', alias });
      expect(bad.statusCode, alias).toBe(400);
      expect(bad.json()).toMatchObject({ code: 'INVALID_ALIAS' });
    }
    // Empty alias = random code.
    expect((await create({ url: 'https://example.com', alias: '' })).statusCode).toBe(201);
  });

  it('rejects unsafe targets with RFC 9457 problems', async () => {
    const cases: [string, string][] = [
      ['javascript:alert(1)', 'INVALID_URL'],
      ['data:text/html,<script>1</script>', 'INVALID_URL'],
      ['http://127.0.0.1/admin', 'PRIVATE_URL_NOT_ALLOWED'],
      ['https://tools.yudistira.dev/s/abc', 'SELF_REFERENCE_NOT_ALLOWED'],
    ];
    for (const [url, code] of cases) {
      const res = await create({ url });
      expect(res.statusCode, url).toBe(400);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(problemDetailsSchema.parse(res.json()).code).toBe(code);
    }
    expect((await create({})).json()).toMatchObject({ code: 'INVALID_URL' });
    expect((await create({ url: 'https://example.com', expiresIn: '5y' })).json()).toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('rejects loops to the request host too (e.g. a second domain in front of the gateway)', async () => {
    const res = await app.inject({ method: 'POST', url: `${BASE}/links`, headers: { host: 'short.example.net' }, payload: { url: 'https://short.example.net/s/x1y2z3' } });
    expect(res.json()).toMatchObject({ code: 'SELF_REFERENCE_NOT_ALLOWED' });
  });

  it('expires links: 410 on redirect, owner can still see and delete them', async () => {
    const created = createShortLinkResponseSchema.parse((await create({ url: 'https://example.com', alias: 'soon', expiresIn: '1h' })).json());
    expect(created.expiresAt).toBe('2026-12-02T11:00:00.000Z');
    expect((await app.inject({ method: 'GET', url: '/s/soon/go' })).statusCode).toBe(302);

    clock = new Date('2026-12-02T11:00:00.000Z');
    for (const path of ['/s/soon', '/s/soon/go', '/s/soon/image']) {
      const gone = await app.inject({ method: 'GET', url: path });
      expect(gone.statusCode, path).toBe(410);
      expect(gone.json(), path).toMatchObject({ code: 'LINK_EXPIRED' });
      expect(gone.headers['cache-control'], path).toBe('no-store');
      expect(gone.headers.location, path).toBeUndefined();
    }

    const stats = await app.inject({ method: 'GET', url: `${BASE}/links/soon`, headers: { 'x-owner-token': created.ownerToken } });
    expect(shortLinkSchema.parse(stats.json())).toMatchObject({ expired: true, clickCount: 1, previewCount: 0 });
  });

  it('lets only the owner read stats and delete; deletion takes effect immediately', async () => {
    const created = createShortLinkResponseSchema.parse((await create({ url: 'https://example.com', alias: 'mine' })).json());
    const owner = { 'x-owner-token': created.ownerToken };

    for (const headers of [{}, { 'x-owner-token': 'wrong-token' }, { 'x-owner-token': 'x'.repeat(200) }]) {
      expect((await app.inject({ method: 'GET', url: `${BASE}/links/mine`, headers })).statusCode).toBe(404);
      expect((await app.inject({ method: 'DELETE', url: `${BASE}/links/mine`, headers })).statusCode).toBe(404);
    }
    expect((await app.inject({ method: 'GET', url: `${BASE}/links/MINE`, headers: owner })).statusCode).toBe(200);

    const del = await app.inject({ method: 'DELETE', url: `${BASE}/links/mine`, headers: owner });
    expect(deleteShortLinkResponseSchema.parse(del.json())).toEqual({ code: 'mine', deleted: true });
    expect((await app.inject({ method: 'GET', url: '/s/mine' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `${BASE}/links/mine`, headers: owner })).statusCode).toBe(404);
  });

  it('answers 404 for unknown or malformed codes', async () => {
    for (const url of ['/s/nope1234', '/s/a', '/s/%E2%9C%93', `/s/${'a'.repeat(70)}`]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(res.json()).toMatchObject({ code: 'LINK_NOT_FOUND' });
    }
  });

  it('answers 503 SERVICE_DISABLED when the feature is off (health still answers)', async () => {
    await app.close();
    await build(null, false);
    expect(urlShortenerHealthSchema.parse((await app.inject({ method: 'GET', url: `${BASE}/health` })).json()).status).toBe('disabled');
    expect((await create({ url: 'https://example.com' })).json()).toMatchObject({ code: 'SERVICE_DISABLED', status: 503 });
    expect((await app.inject({ method: 'GET', url: '/s/abcd2345' })).statusCode).toBe(503);
  });

  it('rate-limits link creation and redirects', async () => {
    await app.close();
    await build({ create: 2, manage: 10, redirect: 3, windowMs: 60_000 });
    expect((await create({ url: 'https://example.com', alias: 'rl-one' })).statusCode).toBe(201);
    expect((await create({ url: 'https://example.com' })).statusCode).toBe(201);
    const limited = await create({ url: 'https://example.com' });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect(limited.headers['retry-after']).toBeDefined();

    for (let i = 0; i < 3; i += 1) expect((await app.inject({ method: 'GET', url: '/s/rl-one/go' })).statusCode).toBe(302);
    expect((await app.inject({ method: 'GET', url: '/s/rl-one/go' })).statusCode).toBe(429);
  });
});

describe('code helpers', () => {
  it('generates codes from the look-alike-free alphabet', () => {
    for (let i = 0; i < 200; i += 1) expect(randomShortCode()).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/);
  });
  it('normalizes codes', () => {
    expect(normalizeCode(' AbC ')).toBe('abc');
    expect(normalizeCode('a_b')).toBeNull();
    expect(normalizeCode('')).toBeNull();
  });
});
