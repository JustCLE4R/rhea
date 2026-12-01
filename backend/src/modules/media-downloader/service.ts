import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Readable } from 'node:stream';
import type {
  CreateMediaJobRequest,
  CreateMediaJobResponse,
  MediaDownloaderHealth,
  MediaFormat,
  MediaInfo,
  MediaJob,
} from '@utilix/shared';
import { redactUrl, type Resolver, systemResolver, UrlGuardError, validatePublicHttpUrl } from '../../infra/net-guard';
import { safeFetch, SafeFetchError, sniffImageType } from '../../infra/safe-fetch';
import type { MediaDownloaderConfig } from './config';
import { isMediaError, MediaError } from './errors';
import type { DownloadSelection } from './extractor/types';
import { mergeContainerFor } from './extractor/ytdlp-args';
import { isActive } from './job-state';
import type { MediaQueue, MediaStateStore, StoredInspection } from './queue';
import type { MediaJobRecord, MediaJobRepository } from './repository';
import type { MediaStorage } from './storage';

export interface ServiceLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface MediaDownloaderServiceDeps {
  config: MediaDownloaderConfig;
  repository: MediaJobRepository;
  queue: MediaQueue;
  state: MediaStateStore;
  storage: MediaStorage;
  logger: ServiceLogger;
  resolver?: Resolver;
  now?: () => Date;
  /** Fetches thumbnail bytes; defaults to an SSRF-safe fetch (pinned public IP, size cap, image sniffing). */
  thumbnailFetcher?: ThumbnailFetcher;
}

export interface Thumbnail {
  body: Buffer;
  contentType: string;
}

export type ThumbnailFetcher = (url: string) => Promise<Thumbnail>;

const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;
const THUMBNAIL_CACHE_ENTRIES = 100;

export function createSafeThumbnailFetcher(resolver?: Resolver): ThumbnailFetcher {
  return async (url) => {
    const result = await safeFetch(url, { maxBytes: THUMBNAIL_MAX_BYTES, timeoutMs: 10_000, resolver });
    const contentType = sniffImageType(result.body);
    if (!contentType) throw new SafeFetchError('http', 'Upstream response is not an image.');
    return { body: result.body, contentType };
  };
}

export interface FileDownload {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  open(range?: { start: number; end: number }): Readable;
}

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function clientKeyFor(ip: string): string {
  return sha256(`media-downloader:${ip}`);
}

/** The persisted selection, re-validated by the worker before use. */
export interface StoredJobOptions {
  selection: DownloadSelection;
  sourceUrl: string;
  expectedSizes: Record<string, number | null>;
}

export function toJobDto(job: MediaJobRecord): MediaJob {
  return {
    jobId: job.id,
    kind: job.kind,
    status: job.status,
    platform: job.platform,
    title: job.title,
    formatId: job.formatId,
    progress: Math.max(0, Math.min(100, job.progress)),
    downloadedBytes: job.downloadedBytes,
    totalBytes: job.totalBytes,
    speed: job.speedBps,
    eta: job.etaSeconds,
    fileName: job.status === 'completed' ? job.outputFilename : null,
    fileSize: job.status === 'completed' ? job.fileSize : null,
    mimeType: job.status === 'completed' ? job.mimeType : null,
    error: job.errorCode ? { code: job.errorCode, message: job.errorMessage ?? 'The job failed.' } : null,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    completedAt: job.completedAt?.toISOString() ?? null,
    expiresAt: job.expiresAt?.toISOString() ?? null,
  };
}

/** API-side orchestration: validation, limits, authorization. Long work happens in the worker. */
export class MediaDownloaderService {
  private readonly deps: MediaDownloaderServiceDeps;
  private readonly now: () => Date;
  private readonly fetchThumbnail: ThumbnailFetcher;
  /** Small in-process cache (insertion-ordered Map used as an LRU-ish FIFO). */
  private readonly thumbnails = new Map<string, { thumbnail: Thumbnail; expiresAt: number }>();

  constructor(deps: MediaDownloaderServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
    this.fetchThumbnail = deps.thumbnailFetcher ?? createSafeThumbnailFetcher(deps.resolver);
  }

  /**
   * Same-origin thumbnail for an inspection. Only the URL yt-dlp reported for a still-cached
   * inspection is fetched (never a client-supplied URL), through the SSRF-safe fetcher. Keeps the
   * strict CSP (`img-src 'self'`) and never exposes visitors' IPs to the platform's CDN.
   */
  async getThumbnail(mediaId: string): Promise<Thumbnail> {
    const nowMs = this.now().getTime();
    const cached = this.thumbnails.get(mediaId);
    if (cached && cached.expiresAt > nowMs) return cached.thumbnail;

    const inspection = await this.infra('getInspection', () => this.deps.state.getInspection(mediaId));
    if (!inspection) throw new MediaError('INSPECTION_EXPIRED');
    const url = inspection.media.thumbnail;
    if (!url) throw new MediaError('MEDIA_NOT_FOUND', 'This media has no thumbnail.');

    let thumbnail: Thumbnail;
    try {
      thumbnail = await this.fetchThumbnail(url);
    } catch (err) {
      this.deps.logger.info({ url: redactUrl(url), reason: err instanceof SafeFetchError ? err.reason : 'error' }, 'thumbnail fetch failed');
      throw new MediaError('MEDIA_NOT_FOUND', 'The thumbnail could not be loaded.');
    }

    this.thumbnails.set(mediaId, { thumbnail, expiresAt: new Date(inspection.expiresAt).getTime() });
    while (this.thumbnails.size > THUMBNAIL_CACHE_ENTRIES) {
      const oldest = this.thumbnails.keys().next().value;
      if (oldest === undefined) break;
      this.thumbnails.delete(oldest);
    }
    return thumbnail;
  }

  /** Infrastructure outages (Redis/queue down) become 503 instead of a generic 500. */
  private async infra<T>(operation: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (isMediaError(err)) throw err;
      this.deps.logger.error({ err, operation }, 'media downloader infrastructure error');
      throw new MediaError('SERVICE_DISABLED', 'The media downloader is temporarily unavailable. Please try again later.');
    }
  }

  async inspect(rawUrl: string, clientKey: string): Promise<MediaInfo> {
    let url: URL;
    try {
      url = await validatePublicHttpUrl(rawUrl, this.deps.resolver ?? systemResolver);
    } catch (err) {
      if (err instanceof UrlGuardError) throw new MediaError(err.code, err.message);
      throw err;
    }

    const started = Date.now();
    const result = await this.infra('inspect', () => this.deps.queue.inspect(url.href, this.deps.config.inspectTimeoutMs));
    if (!result.ok) {
      this.deps.logger.info({ url: redactUrl(url.href), code: result.code, clientKey: clientKey.slice(0, 12) }, 'media inspection failed');
      throw new MediaError(result.code, result.message);
    }

    const mediaId = randomBytes(18).toString('base64url');
    const expiresAt = new Date(this.now().getTime() + this.deps.config.inspectionTtlSeconds * 1000).toISOString();
    const stored: StoredInspection = { mediaId, sourceUrl: url.href, media: result.media, ffmpegAvailable: result.ffmpegAvailable, expiresAt };
    await this.infra('saveInspection', () => this.deps.state.saveInspection(stored, this.deps.config.inspectionTtlSeconds));
    this.deps.logger.info(
      { url: redactUrl(url.href), platform: result.media.platform, formats: result.media.formats.length, durationMs: Date.now() - started },
      'media inspected',
    );
    return { mediaId, expiresAt, ...result.media };
  }

  /** Resolves and validates the requested selection against the stored inspection. */
  private resolveSelection(request: CreateMediaJobRequest, inspection: StoredInspection): { selection: DownloadSelection; formatId: string; parts: MediaFormat[] } {
    const { media, ffmpegAvailable } = inspection;
    if (request.kind === 'subtitle') {
      const track = media.subtitles.find((t) => t.language === request.language && t.automatic === request.automatic);
      if (!track) throw new MediaError('UNSUPPORTED_FORMAT', 'The requested subtitles are not available.');
      return {
        selection: { kind: 'subtitle', language: request.language, automatic: request.automatic, subtitleFormat: request.subtitleFormat },
        formatId: `subs:${request.language}${request.automatic ? ':auto' : ''}`,
        parts: [],
      };
    }

    const ids = request.formatId.split('+');
    const parts = ids.map((id) => media.formats.find((f) => f.formatId === id));
    if (parts.some((p) => !p?.downloadable)) throw new MediaError('UNSUPPORTED_FORMAT');
    const formats = parts as MediaFormat[];

    if (request.kind === 'video') {
      if (formats.length === 2) {
        const [video, audio] = formats as [MediaFormat, MediaFormat];
        if (video.type === 'audio' || audio.type !== 'audio') {
          throw new MediaError('UNSUPPORTED_FORMAT', 'Combine one video stream with one audio stream (video+audio).');
        }
        if (!ffmpegAvailable) throw new MediaError('UNSUPPORTED_FORMAT', 'Merging separate streams is not available on this server.');
        return { selection: { kind: 'video', formatId: request.formatId, mergeContainer: mergeContainerFor(video.extension, audio.extension) }, formatId: request.formatId, parts: formats };
      }
      if (formats[0]?.type === 'audio') throw new MediaError('UNSUPPORTED_FORMAT', 'Use kind "audio" for audio-only formats.');
      return { selection: { kind: 'video', formatId: request.formatId, mergeContainer: null }, formatId: request.formatId, parts: formats };
    }

    // audio
    if (formats.length !== 1 || !formats[0]) throw new MediaError('UNSUPPORTED_FORMAT', 'Select a single audio format.');
    const format = formats[0];
    if (format.type === 'video-only') throw new MediaError('UNSUPPORTED_FORMAT', 'This format has no audio track.');
    const needsFfmpeg = request.audioFormat !== 'original' || format.type === 'video';
    if (needsFfmpeg && !ffmpegAvailable) throw new MediaError('UNSUPPORTED_FORMAT', 'Audio conversion is not available on this server.');
    // Extracting audio from a muxed video requires conversion; "original" keeps the source codec.
    const audioFormat = format.type === 'video' && request.audioFormat === 'original' ? 'm4a' : request.audioFormat;
    return { selection: { kind: 'audio', formatId: request.formatId, audioFormat }, formatId: request.formatId, parts: formats };
  }

  async createJob(request: CreateMediaJobRequest, clientKey: string): Promise<CreateMediaJobResponse> {
    const inspection = await this.infra('getInspection', () => this.deps.state.getInspection(request.mediaId));
    if (!inspection) throw new MediaError('INSPECTION_EXPIRED');
    const { media } = inspection;
    if (!media.downloadable) throw new MediaError(media.unavailableReason ?? 'UNSUPPORTED_FORMAT');

    const { selection, formatId, parts } = this.resolveSelection(request, inspection);
    const knownSize = parts.reduce<number | null>((sum, p) => (sum === null || p.fileSize === null ? null : sum + p.fileSize), 0);
    if (knownSize !== null && parts.length > 0 && knownSize > this.deps.config.maxFileSizeBytes) throw new MediaError('FILE_TOO_LARGE');

    if ((await this.deps.repository.countActiveByClient(clientKey)) >= this.deps.config.maxJobsPerClient) {
      throw new MediaError('TOO_MANY_ACTIVE_JOBS');
    }
    const counts = await this.infra('downloadCounts', () => this.deps.queue.downloadCounts());
    if (counts.workers === 0) throw new MediaError('SERVICE_DISABLED', 'The media downloader worker is not running. Please try again later.');
    if (counts.waiting >= this.deps.config.maxQueuedJobs) throw new MediaError('QUEUE_FULL');

    const id = randomUUID();
    const accessToken = randomBytes(32).toString('base64url');
    const options: StoredJobOptions = {
      selection,
      sourceUrl: inspection.sourceUrl,
      expectedSizes: Object.fromEntries(parts.map((p) => [p.formatId, p.fileSize])),
    };
    await this.deps.repository.create({
      id,
      accessTokenHash: sha256(accessToken),
      clientKey,
      kind: request.kind,
      mediaUrl: (media.canonicalUrl ?? inspection.sourceUrl).slice(0, 2048),
      platform: media.platform,
      extractorKey: media.extractorKey,
      title: media.title,
      formatId,
      options: options as unknown as Record<string, unknown>,
    });

    try {
      await this.deps.queue.enqueueDownload(id);
    } catch (err) {
      await this.deps.repository.transition(id, 'failed', { errorCode: 'INTERNAL_ERROR', errorMessage: 'The job could not be queued.', completedAt: this.now() });
      this.deps.logger.error({ err, jobId: id }, 'failed to enqueue media download');
      throw new MediaError('SERVICE_DISABLED', 'The download queue is unavailable. Please try again later.');
    }

    this.deps.logger.info({ jobId: id, platform: media.platform, kind: request.kind, formatId }, 'media download job created');
    return { jobId: id, accessToken, status: 'queued' };
  }

  /** Loads a job and checks its token. Unknown id and wrong token are indistinguishable (404). */
  private async authorize(jobId: string, token: string | undefined): Promise<MediaJobRecord> {
    if (!JOB_ID.test(jobId) || !token || token.length > 128) throw new MediaError('JOB_NOT_FOUND');
    const job = await this.deps.repository.findById(jobId);
    const expected = Buffer.from(job?.accessTokenHash ?? sha256('missing'), 'hex');
    const actual = Buffer.from(sha256(token), 'hex');
    if (!job || !timingSafeEqual(expected, actual)) throw new MediaError('JOB_NOT_FOUND');
    return job;
  }

  async getJob(jobId: string, token: string | undefined): Promise<MediaJob> {
    return toJobDto(await this.authorize(jobId, token));
  }

  async getFile(jobId: string, token: string | undefined): Promise<FileDownload> {
    const job = await this.authorize(jobId, token);
    switch (job.status) {
      case 'completed':
        break;
      case 'expired':
        throw new MediaError('JOB_EXPIRED');
      case 'cancelled':
        throw new MediaError('JOB_CANCELLED');
      case 'failed':
        throw new MediaError('JOB_FAILED');
      default:
        throw new MediaError('JOB_NOT_READY');
    }
    if (!job.outputKey || !job.outputFilename || (job.expiresAt && job.expiresAt <= this.now())) throw new MediaError('JOB_EXPIRED');
    const info = await this.deps.storage.stat(job.outputKey);
    if (!info) throw new MediaError('JOB_EXPIRED');
    const key = job.outputKey;
    return {
      fileName: job.outputFilename,
      mimeType: job.mimeType ?? 'application/octet-stream',
      sizeBytes: info.sizeBytes,
      open: (range) => this.deps.storage.createReadStream(key, range),
    };
  }

  /** Cancels an active job, or deletes a finished job's file early. Idempotent. */
  async cancelOrDelete(jobId: string, token: string | undefined): Promise<MediaJob> {
    const job = await this.authorize(jobId, token);
    if (isActive(job.status)) {
      const cancelled = await this.deps.repository.transition(job.id, 'cancelled', {
        errorCode: 'JOB_CANCELLED',
        errorMessage: 'The download was cancelled.',
        completedAt: this.now(),
      });
      if (cancelled) {
        const removed = await this.deps.queue.removeQueued(job.id).catch(() => false);
        if (!removed) await this.deps.queue.requestCancel(job.id).catch((err: unknown) => this.deps.logger.warn({ err, jobId }, 'cancel broadcast failed'));
        if (removed) await this.deps.storage.remove(job.id).catch(() => undefined);
        this.deps.logger.info({ jobId: job.id, wasQueued: removed }, 'media download cancelled');
      }
    } else if (job.status === 'completed') {
      await this.deps.storage.remove(job.id);
      await this.deps.repository.transition(job.id, 'expired', { outputKey: null });
      this.deps.logger.info({ jobId: job.id }, 'media download deleted by owner');
    }
    return toJobDto((await this.deps.repository.findById(job.id)) ?? job);
  }

  async health(): Promise<MediaDownloaderHealth> {
    const timestamp = this.now().toISOString();
    try {
      const [counts, engine] = await Promise.all([this.deps.queue.downloadCounts(), this.deps.state.getEngineStatus()]);
      const ok = counts.workers > 0 && engine !== null && engine.ytDlpVersion !== null;
      return {
        status: ok ? 'ok' : 'degraded',
        queue: counts,
        engine: engine ? { ytDlpVersion: engine.ytDlpVersion, ffmpegAvailable: engine.ffmpegAvailable, jsRuntime: engine.jsRuntime, checkedAt: engine.checkedAt } : null,
        timestamp,
      };
    } catch (err) {
      this.deps.logger.warn({ err }, 'media downloader health check failed');
      return { status: 'degraded', queue: null, engine: null, timestamp };
    }
  }
}
