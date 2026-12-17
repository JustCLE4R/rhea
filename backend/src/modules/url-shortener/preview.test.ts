import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PREVIEW_CONFIG, type PreviewConfig, PreviewService } from './preview';
import { type Fixture, startFixture } from './preview-fixture';
import { ShortenerError } from './errors';

describe('PreviewService cache', () => {
  let fixture: Fixture;
  let now = 0;

  beforeAll(async () => {
    fixture = await startFixture();
  });
  afterAll(async () => {
    await fixture.close();
  });
  beforeEach(() => {
    fixture.reset();
    now = 1_000_000;
  });

  const make = (config: Partial<PreviewConfig> = {}, guard: (url: string) => Promise<void> = async () => undefined) =>
    new PreviewService({
      config: { ...DEFAULT_PREVIEW_CONFIG, fetchEnabled: true, userAgent: 'RheaLinkPreview/1.0', pageTimeoutMs: 300, pageTotalTimeoutMs: 800, imageTimeoutMs: 300, imageTotalTimeoutMs: 800, ...config },
      guard,
      fetchOptions: fixture.fetchOptions,
      now: () => now,
    });

  it('bounds the number of cached destinations and evicts the least recently used', async () => {
    const service = make({ maxEntries: 3 });
    for (const n of [1, 2, 3]) await service.get(fixture.url(`/p/${n}`));
    expect(service.size).toBe(3);
    await service.get(fixture.url('/p/1')); // touch 1, so 2 is now the oldest
    await service.get(fixture.url('/p/4'));
    expect(service.size).toBe(3);
    fixture.reset();
    await service.get(fixture.url('/p/1'));
    await service.get(fixture.url('/p/3'));
    await service.get(fixture.url('/p/4'));
    expect(fixture.total()).toBe(0); // 1, 3 and 4 are still cached
    await service.get(fixture.url('/p/2'));
    expect(fixture.hits.get('/p/2')).toBe(1); // 2 was evicted
  });

  it('bounds the image memory separately: older entries lose their bytes, the newest keeps its image', async () => {
    const service = make({ maxImages: 2 });
    for (const n of [1, 2, 3, 4]) await service.get(fixture.url(`/img-page-${n}`));
    expect(service.imagesCached).toBe(2);
    expect(await service.getImage(fixture.url('/img-page-4'))).not.toBeNull();
    expect(await service.getImage(fixture.url('/img-page-3'))).not.toBeNull();
    expect((await service.get(fixture.url('/img-page-1'))).hasImage).toBe(false);
    expect(service.size).toBe(4);
  });

  it('releases the image count when an entry is evicted or expires', async () => {
    const service = make({ maxEntries: 1 });
    await service.get(fixture.url('/img-page-1'));
    expect(service.imagesCached).toBe(1);
    await service.get(fixture.url('/p/1'));
    expect(service.imagesCached).toBe(0);
    now += 2 * 60 * 60_000;
    await service.get(fixture.url('/img-page-1'));
    expect(service.imagesCached).toBe(1);
    now += 2 * 60 * 60_000;
    await service.get(fixture.url('/p/1'));
    expect(service.imagesCached).toBe(0);
  });

  it('keeps a success for an hour and a failure for five minutes', async () => {
    const service = make();
    await service.get(fixture.url('/p/1'));
    await service.get(fixture.url('/err'));
    now += 5 * 60_000 - 1;
    await service.get(fixture.url('/p/1'));
    await service.get(fixture.url('/err'));
    expect(fixture.hits.get('/err')).toBe(1);
    now += 2;
    await service.get(fixture.url('/err'));
    expect(fixture.hits.get('/err')).toBe(2);
    expect(fixture.hits.get('/p/1')).toBe(1);
    now += 60 * 60_000;
    await service.get(fixture.url('/p/1'));
    expect(fixture.hits.get('/p/1')).toBe(2);
  });

  it('single-flights concurrent first visits and never throws for a failing destination', async () => {
    const service = make();
    const views = await Promise.all([1, 2, 3, 4, 5].map(() => service.get(fixture.url('/slow'))));
    expect(fixture.hits.get('/slow')).toBe(1);
    for (const view of views) expect(view.outcome).toMatchObject({ kind: 'failed', reason: 'timeout' });
  });

  it('reports an HTTP status failure with the status', async () => {
    const service = make();
    expect((await service.get(fixture.url('/err'))).outcome).toMatchObject({ kind: 'failed', reason: 'http', status: 503 });
    expect((await service.get(fixture.url('/missing-page'))).outcome).toMatchObject({ kind: 'failed', reason: 'http', status: 404 });
  });

  it('classifies a guard failure: private or self-referencing is blocked, an unresolvable host is just unchecked', async () => {
    const service = make({}, async (url) => {
      if (url.includes('/p/1')) throw new ShortenerError('PRIVATE_URL_NOT_ALLOWED');
      if (url.includes('/p/2')) throw new ShortenerError('SELF_REFERENCE_NOT_ALLOWED');
      if (url.includes('/p/3')) throw new ShortenerError('INVALID_URL');
      if (url.includes('/p/4')) throw new Error('boom');
    });
    expect((await service.get(fixture.url('/p/1'))).blocked).toBe(true);
    expect((await service.get(fixture.url('/p/2'))).blocked).toBe(true);
    expect((await service.get(fixture.url('/p/3'))).outcome).toMatchObject({ kind: 'failed', reason: 'network' });
    expect((await service.get(fixture.url('/p/4'))).blocked).toBe(false);
    expect(fixture.total()).toBe(0);
    expect(await service.blockedReason(fixture.url('/p/1'))).toContain('private or local network');
    expect(await service.blockedReason(fixture.url('/p/3'))).toBeNull();
  });

  it('blockedReason does not fetch the page when nothing is cached', async () => {
    const service = make();
    expect(await service.blockedReason(fixture.url('/p/9'))).toBeNull();
    expect(fixture.total()).toBe(0);
  });
});
