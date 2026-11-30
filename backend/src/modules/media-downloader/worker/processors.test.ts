import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Resolver } from '../../../infra/net-guard';
import { MediaError } from '../errors';
import * as fx from '../extractor/fixtures';
import type { DownloadProgress, DownloadRequest, MediaExtractor } from '../extractor/types';
import { normalizeYtDlpInfo } from '../extractor/ytdlp-normalize';
import { InMemoryMediaJobRepository } from '../repository';
import type { StoredJobOptions } from '../service';
import { LocalMediaStorage } from '../storage';
import { silentLogger, testConfig } from '../test-utils';
import { processDownload, processInspect, processMaintenance, type ProcessorDeps } from './processors';

const resolver: Resolver = async (host) => {
  if (host === 'www.youtube.com' || host === 'youtu.be') return [{ address: '142.250.72.14', family: 4 }];
  if (host === 'evil.example.org') return [{ address: '10.0.0.1', family: 4 }];
  throw new Error('ENOTFOUND');
};

type DownloadImpl = (req: DownloadRequest, onProgress: (p: DownloadProgress) => void) => Promise<{ filePath: string; extension: string; sizeBytes: number }>;

function fakeExtractor(download: DownloadImpl): MediaExtractor {
  return {
    id: 'fake',
    inspect: async (url) => normalizeYtDlpInfo(fx.youtubeVideo, url.href, { ffmpegAvailable: true, maxDurationSeconds: 14_400 }),
    download,
    engineInfo: async () => ({ ytDlpVersion: 'test', ffmpegAvailable: true, jsRuntime: null }),
  };
}

const options: StoredJobOptions = {
  selection: { kind: 'video', formatId: '137+140', mergeContainer: 'mp4' },
  sourceUrl: 'https://www.youtube.com/watch?v=abc123XYZ00',
  expectedSizes: { '137': 800, '140': 200 },
};

describe('worker processors', () => {
  let root: string;
  let repo: InMemoryMediaJobRepository;
  let storage: LocalMediaStorage;

  const deps = (extractor: MediaExtractor, overrides: Partial<ProcessorDeps> = {}): ProcessorDeps => ({
    config: testConfig({ storagePath: root }),
    repository: repo,
    storage,
    extractor,
    logger: silentLogger,
    resolver,
    ...overrides,
  });

  const createJob = async (opts: StoredJobOptions = options) => {
    const id = randomUUID();
    await repo.create({
      id,
      accessTokenHash: 'h',
      clientKey: 'c',
      kind: opts.selection.kind,
      mediaUrl: opts.sourceUrl,
      platform: 'youtube',
      extractorKey: 'Youtube',
      title: 'My: Video',
      formatId: '137+140',
      options: opts as unknown as Record<string, unknown>,
    });
    return id;
  };

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'utilix-proc-'));
    repo = new InMemoryMediaJobRepository();
    storage = new LocalMediaStorage(root);
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('inspects public URLs and returns failures as data (not exceptions)', async () => {
    const ok = await processInspect({ url: 'https://youtu.be/abc123XYZ00' }, deps(fakeExtractor(async () => { throw new Error('unused'); })));
    expect(ok).toMatchObject({ ok: true, ffmpegAvailable: true });

    const blocked = await processInspect({ url: 'https://evil.example.org/x' }, deps(fakeExtractor(async () => { throw new Error('unused'); })));
    expect(blocked).toEqual({ ok: false, code: 'PRIVATE_URL_NOT_ALLOWED', message: expect.any(String) });

    const failing = fakeExtractor(async () => { throw new Error('unused'); });
    failing.inspect = async () => { throw new MediaError('GEO_RESTRICTED'); };
    expect(await processInspect({ url: 'https://youtu.be/x' }, deps(failing))).toMatchObject({ ok: false, code: 'GEO_RESTRICTED' });
  });

  it('runs a download to completion: progress, final file, metadata, expiry', async () => {
    const id = await createJob();
    const seenStatuses: string[] = [];
    const extractor = fakeExtractor(async (req, onProgress) => {
      seenStatuses.push((await repo.findById(id))?.status ?? '');
      onProgress({ phase: 'downloading', progress: 50, downloadedBytes: 500, totalBytes: 1000, speed: 100, eta: 5 });
      onProgress({ phase: 'processing', progress: 97, downloadedBytes: 1000, totalBytes: 1000, speed: null, eta: null });
      const filePath = path.join(req.workDir, 'media.mp4');
      await writeFile(filePath, 'x'.repeat(1000));
      await writeFile(path.join(req.workDir, 'media.f137.mp4'), 'leftover');
      return { filePath, extension: 'mp4', sizeBytes: 1000 };
    });
    await processDownload(id, deps(extractor));

    const job = await repo.findById(id);
    expect(seenStatuses).toEqual(['inspecting']);
    expect(job).toMatchObject({
      status: 'completed',
      progress: 100,
      outputKey: `${id}/media.mp4`,
      outputFilename: 'My Video.mp4',
      mimeType: 'video/mp4',
      fileSize: 1000,
      errorCode: null,
    });
    expect(job?.expiresAt?.getTime()).toBeGreaterThan(Date.now());
    expect(await storage.usageBytes()).toBe(1000); // intermediate removed
  });

  it('records failures with the mapped code and cleans up partial files', async () => {
    const id = await createJob();
    const extractor = fakeExtractor(async (req) => {
      await writeFile(path.join(req.workDir, 'media.mp4.part'), 'partial');
      throw new MediaError('MEDIA_UNAVAILABLE');
    });
    await processDownload(id, deps(extractor));
    expect(await repo.findById(id)).toMatchObject({ status: 'failed', errorCode: 'MEDIA_UNAVAILABLE' });
    expect(await storage.listJobDirectories()).toEqual([]);
  });

  it('maps unexpected crashes to INTERNAL_ERROR without leaking details', async () => {
    const id = await createJob();
    await processDownload(id, deps(fakeExtractor(async () => { throw new Error('ENOENT /opt/secret/path'); })));
    const job = await repo.findById(id);
    expect(job).toMatchObject({ status: 'failed', errorCode: 'INTERNAL_ERROR' });
    expect(job?.errorMessage).not.toContain('/opt/');
  });

  it('marks a job cancelled when its signal aborts', async () => {
    const id = await createJob();
    const controller = new AbortController();
    const extractor = fakeExtractor(async () => {
      controller.abort('cancelled');
      throw new MediaError('JOB_CANCELLED');
    });
    await processDownload(id, deps(extractor), controller.signal);
    expect(await repo.findById(id)).toMatchObject({ status: 'cancelled', errorCode: 'JOB_CANCELLED' });
  });

  it('marks shutdown interruptions as failed with a retry hint', async () => {
    const id = await createJob();
    const controller = new AbortController();
    const extractor = fakeExtractor(async () => {
      controller.abort('shutdown');
      throw new MediaError('JOB_CANCELLED');
    });
    await processDownload(id, deps(extractor), controller.signal);
    expect(await repo.findById(id)).toMatchObject({ status: 'failed', errorCode: 'DOWNLOAD_FAILED', errorMessage: expect.stringContaining('restart') });
  });

  it('discards the output when the job was cancelled while finishing', async () => {
    const id = await createJob();
    const extractor = fakeExtractor(async (req) => {
      const filePath = path.join(req.workDir, 'media.mp4');
      await writeFile(filePath, 'x');
      await repo.transition(id, 'cancelled', { errorCode: 'JOB_CANCELLED' });
      return { filePath, extension: 'mp4', sizeBytes: 1 };
    });
    await processDownload(id, deps(extractor));
    expect((await repo.findById(id))?.status).toBe('cancelled');
    expect(await storage.listJobDirectories()).toEqual([]);
  });

  it('skips jobs that are no longer active (idempotent re-delivery)', async () => {
    const id = await createJob();
    await repo.transition(id, 'cancelled');
    let called = false;
    await processDownload(id, deps(fakeExtractor(async () => { called = true; throw new Error('x'); })));
    expect(called).toBe(false);
    await processDownload(randomUUID(), deps(fakeExtractor(async () => { called = true; throw new Error('x'); })));
    expect(called).toBe(false);
  });

  it('refuses to start when the storage budget is exhausted', async () => {
    const id = await createJob();
    await processDownload(id, deps(fakeExtractor(async () => { throw new Error('unused'); }), { config: testConfig({ storagePath: root, storageMaxBytes: 500 }) }));
    expect(await repo.findById(id)).toMatchObject({ status: 'failed', errorCode: 'STORAGE_LIMIT_EXCEEDED' });
  });

  it('re-validates the stored URL in the worker (no trust in queued data)', async () => {
    const id = await createJob({ ...options, sourceUrl: 'https://evil.example.org/x' });
    await processDownload(id, deps(fakeExtractor(async () => { throw new Error('unused'); })));
    expect(await repo.findById(id)).toMatchObject({ status: 'failed', errorCode: 'PRIVATE_URL_NOT_ALLOWED' });
  });

  describe('maintenance', () => {
    it('expires old files, recovers stale jobs, removes orphans and purges old rows', async () => {
      let now = new Date('2026-12-01T10:00:00Z');
      repo = new InMemoryMediaJobRepository(() => now);

      // A completed job whose file expired.
      const expired = await createJob();
      const dir = await storage.prepareWorkspace(expired);
      await writeFile(path.join(dir, 'media.mp4'), 'x');
      await repo.transition(expired, 'inspecting');
      await repo.transition(expired, 'downloading');
      await repo.transition(expired, 'completed', { outputKey: `${expired}/media.mp4`, expiresAt: new Date('2026-12-01T10:30:00Z') });

      // A job stuck in "downloading" whose worker died.
      const stale = await createJob();
      await repo.transition(stale, 'inspecting');
      await repo.transition(stale, 'downloading');

      // A job still genuinely running.
      const running = await createJob();
      await repo.transition(running, 'inspecting');

      // A failed job older than retention.
      const old = await createJob();
      await repo.transition(old, 'failed');

      // An orphan directory with no job.
      const orphan = randomUUID();
      const orphanDir = await storage.prepareWorkspace(orphan);
      const past = new Date('2026-11-30T00:00:00Z');
      await utimes(orphanDir, past, past);

      now = new Date('2026-12-09T11:00:00Z');
      const report = await processMaintenance({
        config: testConfig({ storagePath: root }),
        repository: repo,
        storage,
        logger: silentLogger,
        getQueueState: async (jobId) => (jobId === running ? 'active' : 'unknown'),
        now: () => now,
      });

      expect(report).toMatchObject({ expired: 1, staleFailed: 2, orphansRemoved: 1 }); // dead worker + overdue job
      expect((await repo.findById(expired))?.status).toBe('expired');
      expect((await repo.findById(stale))?.status).toBe('failed');
      expect((await repo.findById(running))?.status).toBe('failed'); // overdue beyond job timeout → recovered too
      expect(await repo.findById(old)).toBeNull();
      expect(await storage.listJobDirectories()).toEqual([]);
    });

    it('leaves healthy active jobs alone', async () => {
      const running = await createJob();
      await repo.transition(running, 'inspecting');
      const report = await processMaintenance({
        config: testConfig({ storagePath: root }),
        repository: repo,
        storage,
        logger: silentLogger,
        getQueueState: async () => 'active',
        now: () => new Date(Date.now() + 5 * 60_000),
      });
      expect(report.staleFailed).toBe(0);
      expect((await repo.findById(running))?.status).toBe('inspecting');
    });
  });
});
