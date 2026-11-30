import type { MediaErrorCode } from '@utilix/shared';
import { redactUrl, UrlGuardError, validatePublicHttpUrl, type Resolver } from '../../../infra/net-guard';
import type { MediaDownloaderConfig } from '../config';
import { defaultMessage, isMediaError } from '../errors';
import type { MediaExtractor } from '../extractor/types';
import { buildDownloadFileName, mimeTypeForExtension } from '../files';
import type { InspectJobData, InspectJobResult } from '../queue';
import { isActive } from '../job-state';
import type { MediaJobRepository } from '../repository';
import type { StoredJobOptions } from '../service';
import type { MediaStorage } from '../storage';

export interface WorkerLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface ProcessorDeps {
  config: MediaDownloaderConfig;
  repository: MediaJobRepository;
  storage: MediaStorage;
  extractor: MediaExtractor;
  logger: WorkerLogger;
  resolver?: Resolver;
  now?: () => Date;
}

function errorDetails(err: unknown): { code: MediaErrorCode; message: string } {
  if (isMediaError(err)) return { code: err.mediaCode, message: err.message };
  if (err instanceof UrlGuardError) return { code: err.code, message: err.message };
  return { code: 'INTERNAL_ERROR', message: defaultMessage('INTERNAL_ERROR') };
}

/** `media-inspect` processor. Returns a result object instead of throwing so codes survive BullMQ. */
export async function processInspect(data: InspectJobData, deps: ProcessorDeps, signal?: AbortSignal): Promise<InspectJobResult> {
  try {
    // Re-validate in the worker: never trust queue payloads blindly.
    const url = await validatePublicHttpUrl(data.url, deps.resolver);
    const media = await deps.extractor.inspect(url, { timeoutMs: deps.config.inspectTimeoutMs, signal });
    return { ok: true, media, ffmpegAvailable: deps.config.ffmpegPath !== null };
  } catch (err) {
    const details = errorDetails(err);
    if (details.code === 'INTERNAL_ERROR') deps.logger.error({ err, url: redactUrl(data.url) }, 'inspection crashed');
    return { ok: false, ...details };
  }
}

function parseStoredOptions(raw: Record<string, unknown> | null): StoredJobOptions | null {
  const options = raw as Partial<StoredJobOptions> | null;
  if (!options?.selection || typeof options.sourceUrl !== 'string') return null;
  return { selection: options.selection, sourceUrl: options.sourceUrl, expectedSizes: options.expectedSizes ?? {} };
}

/**
 * `media-download` processor. Idempotent: a re-delivered job (stalled worker) wipes its
 * workspace and starts over; a job that is no longer active (cancelled/expired) is skipped.
 * Business failures are recorded on the job row and NOT thrown (no BullMQ retries).
 */
export async function processDownload(jobId: string, deps: ProcessorDeps, signal?: AbortSignal): Promise<void> {
  const { repository, storage, extractor, config, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const job = await repository.findById(jobId);
  if (!job || !isActive(job.status)) {
    logger.info({ jobId, status: job?.status ?? 'missing' }, 'skipping download job that is no longer active');
    return;
  }

  const fail = async (code: MediaErrorCode, message: string) => {
    await storage.remove(jobId).catch(() => undefined);
    const to = signal?.aborted && code === 'JOB_CANCELLED' ? 'cancelled' : 'failed';
    await repository.transition(jobId, to, { errorCode: code, errorMessage: message.slice(0, 500), completedAt: now(), speedBps: null, etaSeconds: null });
  };

  const options = parseStoredOptions(job.options);
  if (!options) {
    await fail('INTERNAL_ERROR', defaultMessage('INTERNAL_ERROR'));
    logger.error({ jobId }, 'download job has invalid stored options');
    return;
  }

  // Storage guard: free disk and the total media-downloader budget.
  const [free, used] = await Promise.all([storage.freeBytes(), storage.usageBytes()]);
  const expected = Object.values(options.expectedSizes).reduce<number>((sum, size) => sum + (size ?? 0), 0);
  if ((free !== null && free - expected < config.minFreeDiskBytes) || used + expected > config.storageMaxBytes) {
    logger.warn({ jobId, free, used, expected }, 'refusing download: storage limit');
    await fail('STORAGE_LIMIT_EXCEEDED', defaultMessage('STORAGE_LIMIT_EXCEEDED'));
    return;
  }

  const started = Date.now();
  let lastWrite = 0;
  let lastLoggedDecile = -1;
  let pending: Promise<unknown> = Promise.resolve();

  try {
    await validatePublicHttpUrl(options.sourceUrl, deps.resolver);
    const workDir = await storage.prepareWorkspace(jobId);
    if (!(await repository.transition(jobId, 'inspecting', { startedAt: now(), progress: 0 }))) {
      // Re-delivery of a job already past `inspecting` is allowed to continue; anything else stops here.
      const current = await repository.findById(jobId);
      if (!current || !isActive(current.status)) {
        await storage.remove(jobId);
        return;
      }
    }
    logger.info({ jobId, platform: job.platform, kind: job.kind, formatId: job.formatId, url: redactUrl(options.sourceUrl) }, 'download started');

    const result = await extractor.download(
      {
        url: options.sourceUrl,
        workDir,
        selection: options.selection,
        maxFileSizeBytes: config.maxFileSizeBytes,
        timeoutMs: config.jobTimeoutMs,
        signal,
        expectedSizes: options.expectedSizes,
      },
      (progress) => {
        const decile = Math.floor(progress.progress / 25);
        if (decile > lastLoggedDecile) {
          lastLoggedDecile = decile;
          logger.info({ jobId, progress: progress.progress, phase: progress.phase }, 'download progress');
        }
        // Throttle DB writes to ~1/s; phase changes are written immediately.
        const nowMs = Date.now();
        if (nowMs - lastWrite < 1000 && progress.phase === 'downloading') return;
        lastWrite = nowMs;
        pending = pending.then(() =>
          repository
            .updateProgress(jobId, progress.phase, {
              progress: progress.progress,
              downloadedBytes: progress.downloadedBytes,
              totalBytes: progress.totalBytes,
              speedBps: progress.speed,
              etaSeconds: progress.eta,
            })
            .catch((err: unknown) => logger.warn({ err, jobId }, 'progress update failed')),
        );
      },
    );
    await pending;

    const { key, sizeBytes } = await storage.finalize(jobId, result.filePath);
    const completedAt = now();
    const completed = await repository.transition(jobId, 'completed', {
      progress: 100,
      outputKey: key,
      outputFilename: buildDownloadFileName(job.title, result.extension),
      mimeType: mimeTypeForExtension(result.extension),
      fileSize: sizeBytes,
      downloadedBytes: sizeBytes,
      totalBytes: sizeBytes,
      speedBps: null,
      etaSeconds: 0,
      completedAt,
      expiresAt: new Date(completedAt.getTime() + config.fileTtlMs),
    });
    if (!completed) {
      // Cancelled while we were finishing: don't leave the file behind.
      await storage.remove(jobId);
      logger.info({ jobId }, 'download finished after cancellation; output removed');
      return;
    }
    logger.info({ jobId, sizeBytes, durationMs: Date.now() - started, platform: job.platform }, 'download completed');
  } catch (err) {
    await pending;
    const details = signal?.aborted
      ? { code: 'JOB_CANCELLED' as const, message: signal.reason === 'shutdown' ? 'Interrupted by a server restart. Please try again.' : defaultMessage('JOB_CANCELLED') }
      : errorDetails(err);
    if (signal?.reason === 'shutdown') {
      await storage.remove(jobId).catch(() => undefined);
      await repository.transition(jobId, 'failed', { errorCode: 'DOWNLOAD_FAILED', errorMessage: details.message, completedAt: now() });
    } else {
      await fail(details.code, details.message);
    }
    const log = details.code === 'INTERNAL_ERROR' ? logger.error.bind(logger) : logger.info.bind(logger);
    log({ jobId, code: details.code, durationMs: Date.now() - started, ...(details.code === 'INTERNAL_ERROR' ? { err } : {}) }, 'download did not complete');
  }
}

export interface MaintenanceDeps {
  config: MediaDownloaderConfig;
  repository: MediaJobRepository;
  storage: MediaStorage;
  logger: WorkerLogger;
  /** BullMQ state of a download job ('active', 'waiting', … or 'unknown'). */
  getQueueState: (jobId: string) => Promise<string>;
  now?: () => Date;
}

export interface MaintenanceReport {
  expired: number;
  staleFailed: number;
  orphansRemoved: number;
  rowsPurged: number;
  usageBytes: number;
  freeBytes: number | null;
}

/** `media-maintenance` processor: expiry, crash recovery, orphan cleanup, retention. */
export async function processMaintenance(deps: MaintenanceDeps): Promise<MaintenanceReport> {
  const { repository, storage, config, logger } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const report: MaintenanceReport = { expired: 0, staleFailed: 0, orphansRemoved: 0, rowsPurged: 0, usageBytes: 0, freeBytes: null };

  // 1. Expire finished files past their TTL.
  for (const job of await repository.findExpiredCompleted(now, 500)) {
    await storage.remove(job.id);
    if (await repository.transition(job.id, 'expired', { outputKey: null })) report.expired += 1;
  }

  // 2. Recover jobs whose worker crashed: active in the DB but not alive in the queue.
  const staleBefore = new Date(now.getTime() - 2 * 60_000);
  for (const job of await repository.findStaleActive(staleBefore, 200)) {
    const state = await deps.getQueueState(job.id).catch(() => 'unknown');
    const overdue = now.getTime() - job.updatedAt.getTime() > config.jobTimeoutMs + 10 * 60_000;
    if (state === 'active' && !overdue) continue;
    if ((state === 'waiting' || state === 'delayed' || state === 'prioritized') && job.status === 'queued') continue;
    await storage.remove(job.id);
    if (
      await repository.transition(job.id, 'failed', {
        errorCode: 'DOWNLOAD_FAILED',
        errorMessage: 'The download was interrupted. Please try again.',
        completedAt: now,
      })
    ) {
      report.staleFailed += 1;
      logger.warn({ jobId: job.id, status: job.status, queueState: state }, 'recovered stale download job');
    }
  }

  // 3. Remove directories with no live job behind them (crash leftovers).
  for (const dir of await storage.listJobDirectories()) {
    if (now.getTime() - dir.modifiedAt.getTime() < 10 * 60_000) continue;
    const job = await repository.findById(dir.jobId);
    const keep = job !== null && (isActive(job.status) || (job.status === 'completed' && job.outputKey !== null));
    if (!keep) {
      await storage.remove(dir.jobId);
      report.orphansRemoved += 1;
    }
  }

  // 4. Delete old job rows.
  report.rowsPurged = await repository.deleteFinishedBefore(new Date(now.getTime() - config.jobRetentionMs));

  report.usageBytes = await storage.usageBytes();
  report.freeBytes = await storage.freeBytes();
  logger.info({ ...report }, 'media maintenance finished');
  return report;
}
