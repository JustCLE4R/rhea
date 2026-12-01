import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  API_BASE_PATH,
  createMediaJobResponseSchema,
  mediaDownloaderHealthSchema,
  mediaInfoSchema,
  mediaJobSchema,
  mediaPlatformsResponseSchema,
  problemDetailsSchema,
} from '@utilix/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import type { Resolver } from '../../infra/net-guard';
import * as fx from './extractor/fixtures';
import { normalizeYtDlpInfo } from './extractor/ytdlp-normalize';
import { InMemoryMediaStateStore, type InspectJobResult, type MediaQueue, type QueueCounts } from './queue';
import { InMemoryMediaJobRepository } from './repository';
import { MediaDownloaderService, type ThumbnailFetcher } from './service';
import { LocalMediaStorage } from './storage';
import { silentLogger, testConfig } from './test-utils';

const BASE = `${API_BASE_PATH}/media-downloader`;

const resolver: Resolver = async (host) => {
  if (['www.youtube.com', 'youtu.be', 'www.reddit.com'].includes(host)) return [{ address: '142.250.72.14', family: 4 }];
  if (host === 'rebind.example.org') return [{ address: '192.168.1.1', family: 4 }];
  throw new Error('ENOTFOUND');
};

class FakeQueue implements MediaQueue {
  inspectResult: InspectJobResult = {
    ok: true,
    media: normalizeYtDlpInfo(fx.youtubeVideo, 'https://www.youtube.com/watch?v=abc123XYZ00', { ffmpegAvailable: true, maxDurationSeconds: 14_400 }),
    ffmpegAvailable: true,
  };
  inspectedUrls: string[] = [];
  enqueued: string[] = [];
  removed: string[] = [];
  cancelRequests: string[] = [];
  counts: QueueCounts = { waiting: 0, active: 0, workers: 1 };
  removeQueuedResult = true;

  async inspect(url: string): Promise<InspectJobResult> {
    this.inspectedUrls.push(url);
    return this.inspectResult;
  }
  async enqueueDownload(jobId: string) {
    this.enqueued.push(jobId);
  }
  async removeQueued(jobId: string) {
    this.removed.push(jobId);
    return this.removeQueuedResult;
  }
  async requestCancel(jobId: string) {
    this.cancelRequests.push(jobId);
  }
  async downloadCounts() {
    return this.counts;
  }
  async close(): Promise<void> {
    return undefined;
  }
}

describe('media downloader HTTP API', () => {
  let root: string;
  let app: FastifyInstance;
  let queue: FakeQueue;
  let repo: InMemoryMediaJobRepository;
  let storage: LocalMediaStorage;
  let state: InMemoryMediaStateStore;
  let thumbnailFetches: string[];
  let thumbnailFetcher: ThumbnailFetcher;

  const build = async (configOverrides = {}, rateLimit: { inspect: number; jobs: number; windowMs: number } | null = null) => {
    const config = testConfig({ storagePath: root, ...configOverrides });
    const service = new MediaDownloaderService({ config, repository: repo, queue, state, storage, logger: silentLogger, resolver, thumbnailFetcher });
    app = await buildApp({ logger: false }, { mediaDownloader: { service, rateLimit } });
    await app.ready();
  };

  const inspect = async (url = 'https://www.youtube.com/watch?v=abc123XYZ00') =>
    app.inject({ method: 'POST', url: `${BASE}/inspect`, payload: { url } });

  const createJob = async (payload: Record<string, unknown>, ip = '203.0.113.7') =>
    app.inject({ method: 'POST', url: `${BASE}/jobs`, payload, remoteAddress: ip });

  /** Inspect + create a 137+140 job, returning ids. */
  const startJob = async (ip?: string) => {
    const info = mediaInfoSchema.parse((await inspect()).json());
    const res = await createJob({ kind: 'video', mediaId: info.mediaId, formatId: '137+140' }, ip);
    return { res, info };
  };

  /** Simulates the worker finishing a job. */
  const complete = async (jobId: string, content = '0123456789') => {
    const dir = await storage.prepareWorkspace(jobId);
    await writeFile(path.join(dir, 'media.mp4'), content);
    await repo.transition(jobId, 'inspecting');
    await repo.transition(jobId, 'downloading');
    await repo.transition(jobId, 'completed', {
      progress: 100,
      outputKey: `${jobId}/media.mp4`,
      outputFilename: 'Example Video Part 1 2 draft.mp4',
      mimeType: 'video/mp4',
      fileSize: content.length,
      expiresAt: new Date(Date.now() + 60_000),
    });
  };

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'utilix-routes-'));
    queue = new FakeQueue();
    repo = new InMemoryMediaJobRepository();
    storage = new LocalMediaStorage(root);
    state = new InMemoryMediaStateStore();
    thumbnailFetches = [];
    thumbnailFetcher = async (url) => {
      thumbnailFetches.push(url);
      return { body: Buffer.from([0xff, 0xd8, 0xff, 0xe0]), contentType: 'image/jpeg' };
    };
    await build();
  });

  afterEach(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  it('lists supported platforms', async () => {
    const res = await app.inject({ method: 'GET', url: `${BASE}/platforms` });
    const body = mediaPlatformsResponseSchema.parse(res.json());
    expect(body.platforms.map((p) => p.id)).toEqual(expect.arrayContaining(['youtube', 'facebook', 'x', 'tiktok', 'instagram', 'reddit', 'pinterest', 'vimeo', 'dailymotion', 'twitch']));
  });

  it('reports health from queue + engine status without exposing paths', async () => {
    await state.saveEngineStatus({ ytDlpVersion: '2026.10.26', ffmpegAvailable: true, jsRuntime: 'deno 2.9.6', checkedAt: new Date().toISOString() });
    const res = await app.inject({ method: 'GET', url: `${BASE}/health` });
    expect(res.statusCode).toBe(200);
    const body = mediaDownloaderHealthSchema.parse(res.json());
    expect(body.status).toBe('ok');
    expect(res.body).not.toMatch(/\/opt|\/usr|\/data/);

    queue.counts = { waiting: 0, active: 0, workers: 0 };
    expect((await app.inject({ method: 'GET', url: `${BASE}/health` })).statusCode).toBe(503);
  });

  describe('inspect', () => {
    it('returns normalized media info with a mediaId', async () => {
      const res = await inspect();
      expect(res.statusCode).toBe(200);
      const info = mediaInfoSchema.parse(res.json());
      expect(info.platform).toBe('youtube');
      expect(info.mediaId).toMatch(/^[A-Za-z0-9_-]{24}$/);
      expect(queue.inspectedUrls).toEqual(['https://www.youtube.com/watch?v=abc123XYZ00']);
    });

    it.each([
      ['http://localhost:3000/api/v1/health', 'INVALID_URL'],
      ['http://127.0.0.1/', 'PRIVATE_URL_NOT_ALLOWED'],
      ['http://[::1]/', 'PRIVATE_URL_NOT_ALLOWED'],
      ['http://169.254.169.254/latest/meta-data/', 'PRIVATE_URL_NOT_ALLOWED'],
      ['https://rebind.example.org/video', 'PRIVATE_URL_NOT_ALLOWED'],
      ['http://redis/', 'PRIVATE_URL_NOT_ALLOWED'],
      ['file:///etc/passwd', 'INVALID_URL'],
      ['not a url', 'INVALID_URL'],
    ])('rejects %s (%s) before anything is queued', async (url, code) => {
      const res = await inspect(url);
      expect(res.statusCode).toBe(400);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(problemDetailsSchema.parse(res.json()).code).toBe(code);
      expect(queue.inspectedUrls).toEqual([]);
    });

    it('rejects missing/oversized bodies', async () => {
      expect((await app.inject({ method: 'POST', url: `${BASE}/inspect`, payload: {} })).statusCode).toBe(400);
      const huge = await app.inject({ method: 'POST', url: `${BASE}/inspect`, payload: { url: `https://youtu.be/${'a'.repeat(5000)}` } });
      expect(huge.statusCode).toBe(413);
    });

    it('answers 503 (not a hang or a leaky 500) when Redis/the queue is down', async () => {
      queue.inspect = async () => {
        throw new Error('connect ECONNREFUSED 172.18.0.5:6379');
      };
      const res = await inspect();
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ code: 'SERVICE_DISABLED' });
      expect(res.body).not.toContain('ECONNREFUSED');
    });

    it('passes through extraction error codes from the worker', async () => {
      queue.inspectResult = { ok: false, code: 'AGE_RESTRICTED', message: 'This media is age-restricted and requires signing in.' };
      const res = await inspect();
      expect(res.statusCode).toBe(403);
      expect(problemDetailsSchema.parse(res.json())).toMatchObject({ code: 'AGE_RESTRICTED', status: 403 });
    });
  });

  describe('jobs', () => {
    it('creates a job (202) with a one-time access token and enqueues it', async () => {
      const { res } = await startJob();
      expect(res.statusCode).toBe(202);
      const body = createMediaJobResponseSchema.parse(res.json());
      expect(body.status).toBe('queued');
      expect(body.accessToken.length).toBeGreaterThanOrEqual(43);
      expect(queue.enqueued).toEqual([body.jobId]);
      const stored = await repo.findById(body.jobId);
      expect(stored?.accessTokenHash).not.toBe(body.accessToken); // only the hash is stored
      expect(stored?.options).toMatchObject({ selection: { kind: 'video', formatId: '137+140', mergeContainer: 'mp4' } });
    });

    it('validates the selection against the inspection', async () => {
      const info = mediaInfoSchema.parse((await inspect()).json());
      const cases: [Record<string, unknown>, number, string][] = [
        [{ kind: 'video', mediaId: info.mediaId, formatId: '999' }, 422, 'UNSUPPORTED_FORMAT'],
        [{ kind: 'video', mediaId: info.mediaId, formatId: '140+137' }, 422, 'UNSUPPORTED_FORMAT'], // audio first
        [{ kind: 'video', mediaId: info.mediaId, formatId: '140' }, 422, 'UNSUPPORTED_FORMAT'], // audio-only as video
        [{ kind: 'audio', mediaId: info.mediaId, formatId: '137' }, 422, 'UNSUPPORTED_FORMAT'], // no audio track
        [{ kind: 'video', mediaId: info.mediaId, formatId: '137;rm -rf /' }, 422, 'UNSUPPORTED_FORMAT'],
        [{ kind: 'subtitle', mediaId: info.mediaId, language: 'fr' }, 422, 'UNSUPPORTED_FORMAT'],
        [{ kind: 'video', mediaId: 'expired-or-unknown', formatId: '18' }, 410, 'INSPECTION_EXPIRED'],
        [{ kind: 'bogus', mediaId: info.mediaId }, 422, 'UNSUPPORTED_FORMAT'],
      ];
      for (const [payload, status, code] of cases) {
        const res = await createJob(payload);
        expect({ payload, status: res.statusCode, code: res.json().code }).toEqual({ payload, status, code });
      }
      expect(queue.enqueued).toEqual([]);
    });

    it('accepts audio conversion and subtitle jobs', async () => {
      const info = mediaInfoSchema.parse((await inspect()).json());
      expect((await createJob({ kind: 'audio', mediaId: info.mediaId, formatId: '140', audioFormat: 'mp3' })).statusCode).toBe(202);
      expect((await createJob({ kind: 'subtitle', mediaId: info.mediaId, language: 'en', subtitleFormat: 'srt' }, '198.51.100.1')).statusCode).toBe(202);
    });

    it('refuses media that is not downloadable (DRM, live, too long)', async () => {
      queue.inspectResult = { ok: true, media: normalizeYtDlpInfo(fx.drmVideo, 'https://vimeo.com/1', { ffmpegAvailable: true, maxDurationSeconds: 14_400 }), ffmpegAvailable: true };
      const info = mediaInfoSchema.parse((await inspect()).json());
      const res = await createJob({ kind: 'video', mediaId: info.mediaId, formatId: 'dash-1' });
      expect(res.json().code).toBe('DRM_PROTECTED');
    });

    it('enforces the maximum file size up front', async () => {
      await app.close();
      await build({ maxFileSizeBytes: 100_000_000 });
      const { res } = await startJob();
      expect(res.statusCode).toBe(413);
      expect(res.json().code).toBe('FILE_TOO_LARGE');
    });

    it('limits active jobs per client and the global queue', async () => {
      await startJob('203.0.113.9');
      await startJob('203.0.113.9');
      const third = await startJob('203.0.113.9');
      expect(third.res.statusCode).toBe(429);
      expect(third.res.json().code).toBe('TOO_MANY_ACTIVE_JOBS');

      queue.counts = { waiting: 10, active: 2, workers: 1 };
      const full = await startJob('203.0.113.10');
      expect(full.res.statusCode).toBe(503);
      expect(full.res.json().code).toBe('QUEUE_FULL');

      queue.counts = { waiting: 0, active: 0, workers: 0 };
      expect((await startJob('203.0.113.11')).res.json().code).toBe('SERVICE_DISABLED');
    });

    it('requires the job token; wrong tokens and unknown ids are indistinguishable', async () => {
      const { res } = await startJob();
      const { jobId, accessToken } = createMediaJobResponseSchema.parse(res.json());

      const ok = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}`, headers: { 'x-job-token': accessToken } });
      expect(ok.statusCode).toBe(200);
      expect(mediaJobSchema.parse(ok.json())).toMatchObject({ jobId, status: 'queued', progress: 0, fileName: null });
      expect(ok.headers['cache-control']).toBe('no-store');

      for (const headers of [{}, { 'x-job-token': 'wrong' }, { 'x-job-token': 'x'.repeat(500) }]) {
        const denied = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}`, headers });
        expect(denied.statusCode).toBe(404);
        expect(denied.json().code).toBe('JOB_NOT_FOUND');
      }
      const unknown = await app.inject({ method: 'GET', url: `${BASE}/jobs/${randomUUID()}`, headers: { 'x-job-token': accessToken } });
      expect(unknown.statusCode).toBe(404);
      const traversal = await app.inject({ method: 'GET', url: `${BASE}/jobs/..%2F..%2Fetc%2Fpasswd`, headers: { 'x-job-token': accessToken } });
      expect(traversal.statusCode).toBe(404);
    });
  });

  describe('file download', () => {
    it('refuses unfinished jobs', async () => {
      const { jobId, accessToken } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      const res = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}/file?token=${accessToken}` });
      expect(res.statusCode).toBe(409);
      expect(res.json().code).toBe('JOB_NOT_READY');
    });

    it('streams the finished file with safe headers (token via query or header)', async () => {
      const { jobId, accessToken } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      await complete(jobId);
      const res = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}/file?token=${accessToken}` });
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe('0123456789');
      expect(res.headers).toMatchObject({
        'content-type': 'video/mp4',
        'content-length': '10',
        'accept-ranges': 'bytes',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      });
      expect(res.headers['content-disposition']).toContain('attachment; filename="Example Video Part 1 2 draft.mp4"');

      const viaHeader = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}/file`, headers: { 'x-job-token': accessToken } });
      expect(viaHeader.statusCode).toBe(200);

      const status = mediaJobSchema.parse((await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}`, headers: { 'x-job-token': accessToken } })).json());
      expect(status).toMatchObject({ status: 'completed', progress: 100, fileSize: 10, mimeType: 'video/mp4' });
      expect(JSON.stringify(status)).not.toContain(root); // no storage paths
    });

    it('supports byte ranges for resumed downloads', async () => {
      const { jobId, accessToken } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      await complete(jobId);
      const partial = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}/file`, headers: { 'x-job-token': accessToken, range: 'bytes=2-5' } });
      expect(partial.statusCode).toBe(206);
      expect(partial.body).toBe('2345');
      expect(partial.headers['content-range']).toBe('bytes 2-5/10');

      const bad = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}/file`, headers: { 'x-job-token': accessToken, range: 'bytes=50-60' } });
      expect(bad.statusCode).toBe(416);
      expect(bad.headers['content-range']).toBe('bytes */10');
    });

    it('denies another client the file without the token', async () => {
      const { jobId } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      await complete(jobId);
      const res = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}/file?token=guess` });
      expect(res.statusCode).toBe(404);
    });

    it('reports expired files as 410', async () => {
      const { jobId, accessToken } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      await complete(jobId);
      await storage.remove(jobId); // file gone (e.g. storage failure / swept)
      const res = await app.inject({ method: 'GET', url: `${BASE}/jobs/${jobId}/file?token=${accessToken}` });
      expect(res.statusCode).toBe(410);
      expect(res.json().code).toBe('JOB_EXPIRED');
    });
  });

  describe('cancel / delete', () => {
    it('cancels a queued job and removes it from the queue', async () => {
      const { jobId, accessToken } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      const res = await app.inject({ method: 'DELETE', url: `${BASE}/jobs/${jobId}`, headers: { 'x-job-token': accessToken } });
      expect(res.statusCode).toBe(200);
      expect(mediaJobSchema.parse(res.json())).toMatchObject({ status: 'cancelled', error: { code: 'JOB_CANCELLED' } });
      expect(queue.removed).toEqual([jobId]);
      expect(queue.cancelRequests).toEqual([]);
      // Idempotent
      expect((await app.inject({ method: 'DELETE', url: `${BASE}/jobs/${jobId}`, headers: { 'x-job-token': accessToken } })).statusCode).toBe(200);
    });

    it('broadcasts cancellation for running jobs', async () => {
      queue.removeQueuedResult = false;
      const { jobId, accessToken } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      await repo.transition(jobId, 'inspecting');
      await repo.transition(jobId, 'downloading');
      await app.inject({ method: 'DELETE', url: `${BASE}/jobs/${jobId}`, headers: { 'x-job-token': accessToken } });
      expect(queue.cancelRequests).toEqual([jobId]);
      expect((await repo.findById(jobId))?.status).toBe('cancelled');
    });

    it('deletes a finished file early', async () => {
      const { jobId, accessToken } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      await complete(jobId);
      const res = await app.inject({ method: 'DELETE', url: `${BASE}/jobs/${jobId}`, headers: { 'x-job-token': accessToken } });
      expect(mediaJobSchema.parse(res.json()).status).toBe('expired');
      expect(await storage.listJobDirectories()).toEqual([]);
    });

    it('requires the token', async () => {
      const { jobId } = createMediaJobResponseSchema.parse((await startJob()).res.json());
      expect((await app.inject({ method: 'DELETE', url: `${BASE}/jobs/${jobId}` })).statusCode).toBe(404);
      expect((await repo.findById(jobId))?.status).toBe('queued');
    });
  });

  it('rate-limits inspection per client IP', async () => {
    await app.close();
    await build({}, { inspect: 2, jobs: 2, windowMs: 60_000 });
    const hit = () => app.inject({ method: 'POST', url: `${BASE}/inspect`, payload: { url: 'https://youtu.be/x' }, remoteAddress: '198.51.100.20' });
    expect((await hit()).statusCode).toBe(200);
    expect((await hit()).statusCode).toBe(200);
    const limited = await hit();
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: 'RATE_LIMITED', status: 429 });
    expect(limited.headers['retry-after']).toBeDefined();
    const otherClient = await app.inject({ method: 'POST', url: `${BASE}/inspect`, payload: { url: 'https://youtu.be/x' }, remoteAddress: '198.51.100.21' });
    expect(otherClient.statusCode).toBe(200);
  });

  describe('thumbnails', () => {
    it('serves the inspected thumbnail from the same origin and caches it', async () => {
      const info = mediaInfoSchema.parse((await inspect()).json());
      const res = await app.inject({ method: 'GET', url: `${BASE}/thumbnails/${info.mediaId}` });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['cache-control']).toBe('private, max-age=1800');
      expect(res.rawPayload.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);
      // Only the URL yt-dlp reported is fetched.
      expect(thumbnailFetches).toEqual(['https://i.ytimg.com/vi/abc123XYZ00/maxresdefault.jpg']);

      await app.inject({ method: 'GET', url: `${BASE}/thumbnails/${info.mediaId}` });
      expect(thumbnailFetches).toHaveLength(1);
    });

    it('answers 410 for unknown/expired inspections and never fetches arbitrary URLs', async () => {
      for (const id of ['unknown-id', '..%2F..%2Fetc', encodeURIComponent('https://evil.example.org/x.png')]) {
        const res = await app.inject({ method: 'GET', url: `${BASE}/thumbnails/${id}` });
        expect(res.statusCode).toBe(410);
        expect(res.json().code).toBe('INSPECTION_EXPIRED');
      }
      expect(thumbnailFetches).toEqual([]);
    });

    it('answers 404 when the upstream thumbnail cannot be loaded', async () => {
      thumbnailFetcher = async () => {
        throw new Error('blocked');
      };
      await app.close();
      await build();
      const info = mediaInfoSchema.parse((await inspect()).json());
      const res = await app.inject({ method: 'GET', url: `${BASE}/thumbnails/${info.mediaId}` });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('MEDIA_NOT_FOUND');
    });
  });

  it('answers 503 SERVICE_DISABLED when the feature is off', async () => {
    await app.close();
    app = await buildApp({ logger: false });
    await app.ready();
    const res = await app.inject({ method: 'POST', url: `${BASE}/inspect`, payload: { url: 'https://youtu.be/x' } });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe('SERVICE_DISABLED');
    const health = mediaDownloaderHealthSchema.parse((await app.inject({ method: 'GET', url: `${BASE}/health` })).json());
    expect(health.status).toBe('disabled');
  });
});
