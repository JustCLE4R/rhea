import type { MediaErrorCode } from '@utilix/shared';
import { Queue, QueueEvents } from 'bullmq';
import type { Redis } from 'ioredis';
import { MediaError } from './errors';
import type { EngineInfo, InspectedMedia } from './extractor/types';

/**
 * BullMQ wiring shared by the API (producer) and the worker (consumer).
 * - `media-inspect`: short request/response jobs; the API waits for the result.
 * - `media-download`: long-running downloads, `jobId` = database job id.
 * - `media-maintenance`: repeatable cleanup (expiry, stale jobs, orphan files).
 * Cancellation of a running download is broadcast on a Redis pub/sub channel; the worker that
 * owns the job aborts its processor via `worker.cancelJob()`.
 */

export const QUEUE_INSPECT = 'media-inspect';
export const QUEUE_DOWNLOAD = 'media-download';
export const QUEUE_MAINTENANCE = 'media-maintenance';
export const CANCEL_CHANNEL = 'media-downloader:cancel';
const KEY_PREFIX = 'media-downloader';

export interface InspectJobData {
  url: string;
}

export type InspectJobResult =
  | { ok: true; media: InspectedMedia; ffmpegAvailable: boolean }
  | { ok: false; code: MediaErrorCode; message: string };

export interface DownloadJobData {
  jobId: string;
}

export interface QueueCounts {
  waiting: number;
  active: number;
  workers: number;
}

/** What the API needs from the queue. */
export interface MediaQueue {
  inspect(url: string, timeoutMs: number): Promise<InspectJobResult>;
  enqueueDownload(jobId: string): Promise<void>;
  /** Removes a not-yet-started download. Returns true if it was removed. */
  removeQueued(jobId: string): Promise<boolean>;
  /** Asks whichever worker runs the job to abort it. */
  requestCancel(jobId: string): Promise<void>;
  downloadCounts(): Promise<QueueCounts>;
  close(): Promise<void>;
}

export class BullMediaQueue implements MediaQueue {
  private readonly inspectQueue: Queue<InspectJobData, InspectJobResult>;
  private readonly downloadQueue: Queue<DownloadJobData>;
  private readonly inspectEvents: QueueEvents;
  private readonly publisher: Redis;
  private readonly maxWaitingInspections: number;

  /**
   * `connection`: fail-fast ioredis instance for commands. `eventsConnection`: blocking-mode
   * instance (maxRetriesPerRequest: null) dedicated to QueueEvents' blocking stream reads.
   */
  constructor(connection: Redis, eventsConnection: Redis, options: { maxWaitingInspections?: number } = {}) {
    this.inspectQueue = new Queue(QUEUE_INSPECT, { connection });
    this.downloadQueue = new Queue(QUEUE_DOWNLOAD, { connection });
    this.inspectEvents = new QueueEvents(QUEUE_INSPECT, { connection: eventsConnection });
    this.publisher = connection;
    this.maxWaitingInspections = options.maxWaitingInspections ?? 25;
  }

  async inspect(url: string, timeoutMs: number): Promise<InspectJobResult> {
    const [waiting, workers] = await Promise.all([this.inspectQueue.getWaitingCount(), this.inspectQueue.getWorkersCount()]);
    if (workers === 0) throw new MediaError('SERVICE_DISABLED', 'The media downloader worker is not running. Please try again later.');
    if (waiting >= this.maxWaitingInspections) throw new MediaError('QUEUE_FULL');

    const job = await this.inspectQueue.add(
      'inspect',
      { url },
      { attempts: 1, removeOnComplete: { age: 600, count: 1000 }, removeOnFail: { age: 3600, count: 1000 } },
    );
    try {
      // Small grace on top of the worker-side yt-dlp timeout for queueing/transfer.
      return await job.waitUntilFinished(this.inspectEvents, timeoutMs + 15_000);
    } catch (err) {
      await job.remove().catch(() => undefined);
      if (err instanceof Error && /timed out|ttl/i.test(err.message)) throw new MediaError('EXTRACTION_TIMEOUT');
      throw new MediaError('EXTRACTION_FAILED');
    }
  }

  async enqueueDownload(jobId: string): Promise<void> {
    await this.downloadQueue.add(
      'download',
      { jobId },
      // No automatic retries: a re-run would re-download from scratch; users can retry explicitly.
      { jobId, attempts: 1, removeOnComplete: { age: 86_400, count: 5000 }, removeOnFail: { age: 86_400, count: 5000 } },
    );
  }

  async removeQueued(jobId: string): Promise<boolean> {
    const job = await this.downloadQueue.getJob(jobId);
    if (!job) return false;
    if ((await job.isWaiting()) || (await job.isDelayed())) {
      await job.remove();
      return true;
    }
    return false;
  }

  async requestCancel(jobId: string): Promise<void> {
    await this.publisher.publish(CANCEL_CHANNEL, jobId);
  }

  async downloadCounts(): Promise<QueueCounts> {
    const [counts, workers] = await Promise.all([
      this.downloadQueue.getJobCounts('waiting', 'delayed', 'prioritized', 'active'),
      this.downloadQueue.getWorkersCount(),
    ]);
    return {
      waiting: (counts.waiting ?? 0) + (counts.delayed ?? 0) + (counts.prioritized ?? 0),
      active: counts.active ?? 0,
      workers,
    };
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.inspectEvents.close(), this.inspectQueue.close(), this.downloadQueue.close()]);
  }
}

// -------------------------------------------------------------------------------------------------
// Short-lived shared state (inspection cache + engine status), stored in Redis with TTLs.
// -------------------------------------------------------------------------------------------------

export interface StoredInspection {
  mediaId: string;
  /** The validated URL the user submitted (downloads are made from this, through the egress proxy). */
  sourceUrl: string;
  media: InspectedMedia;
  ffmpegAvailable: boolean;
  expiresAt: string;
}

export interface EngineStatus extends EngineInfo {
  checkedAt: string;
}

export interface MediaStateStore {
  saveInspection(inspection: StoredInspection, ttlSeconds: number): Promise<void>;
  getInspection(mediaId: string): Promise<StoredInspection | null>;
  saveEngineStatus(status: EngineStatus, ttlSeconds: number): Promise<void>;
  getEngineStatus(): Promise<EngineStatus | null>;
}

export class RedisMediaStateStore implements MediaStateStore {
  private readonly redis: Redis;

  constructor(redis: Redis) {
    this.redis = redis;
  }

  async saveInspection(inspection: StoredInspection, ttlSeconds: number): Promise<void> {
    await this.redis.set(`${KEY_PREFIX}:inspection:${inspection.mediaId}`, JSON.stringify(inspection), 'EX', ttlSeconds);
  }

  async getInspection(mediaId: string): Promise<StoredInspection | null> {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(mediaId)) return null;
    const raw = await this.redis.get(`${KEY_PREFIX}:inspection:${mediaId}`);
    return raw ? (JSON.parse(raw) as StoredInspection) : null;
  }

  async saveEngineStatus(status: EngineStatus, ttlSeconds: number): Promise<void> {
    await this.redis.set(`${KEY_PREFIX}:engine`, JSON.stringify(status), 'EX', ttlSeconds);
  }

  async getEngineStatus(): Promise<EngineStatus | null> {
    const raw = await this.redis.get(`${KEY_PREFIX}:engine`);
    return raw ? (JSON.parse(raw) as EngineStatus) : null;
  }
}

export class InMemoryMediaStateStore implements MediaStateStore {
  private readonly inspections = new Map<string, { value: StoredInspection; expiresAt: number }>();
  private engine: EngineStatus | null = null;

  async saveInspection(inspection: StoredInspection, ttlSeconds: number): Promise<void> {
    this.inspections.set(inspection.mediaId, { value: inspection, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async getInspection(mediaId: string): Promise<StoredInspection | null> {
    const entry = this.inspections.get(mediaId);
    if (!entry || entry.expiresAt < Date.now()) return null;
    return entry.value;
  }

  async saveEngineStatus(status: EngineStatus): Promise<void> {
    this.engine = status;
  }

  async getEngineStatus(): Promise<EngineStatus | null> {
    return this.engine;
  }
}
