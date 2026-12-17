import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { jobIdFor } from './heuristics';

/** The BullMQ queue between the API (producer) and the worker (consumer, concurrency 1). */
export const QUEUE_SCREENSHOT = 'link-screenshot';

export interface ScreenshotJobData {
  url: string;
}

export interface ScreenshotQueue {
  /** Jobs waiting or running now. */
  pending(): Promise<number>;
  /** Whether a worker is listening; with none, nothing is queued and the page stays as in Batch 4.8. */
  hasWorker(): Promise<boolean>;
  /** Adds the job for a destination. Returns false when one for the same URL is already queued. */
  add(url: string): Promise<boolean>;
  close(): Promise<void>;
}

export class BullScreenshotQueue implements ScreenshotQueue {
  private readonly queue: Queue<ScreenshotJobData>;

  /** `connection`: a fail-fast ioredis instance (commands error quickly when Redis is down). */
  constructor(connection: Redis) {
    this.queue = new Queue<ScreenshotJobData>(QUEUE_SCREENSHOT, { connection });
  }

  async pending(): Promise<number> {
    const counts = await this.queue.getJobCounts('waiting', 'delayed', 'prioritized', 'active');
    return (counts.waiting ?? 0) + (counts.delayed ?? 0) + (counts.prioritized ?? 0) + (counts.active ?? 0);
  }

  async hasWorker(): Promise<boolean> {
    return (await this.queue.getWorkersCount()) > 0;
  }

  async add(url: string): Promise<boolean> {
    const jobId = jobIdFor(url);
    // A finished job is removed on completion, so the same URL can be queued again later; a failed one is
    // kept for an hour for inspection, and cleared here so a retry after the failure marker expires works.
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'failed' || state === 'completed') await existing.remove().catch(() => undefined);
      else return false;
    }
    await this.queue.add('shot', { url }, { jobId, attempts: 1, removeOnComplete: true, removeOnFail: { age: 3600, count: 200 } });
    return true;
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}

/** Test double: records what was queued, dedupes by job id like BullMQ does. */
export class FakeScreenshotQueue implements ScreenshotQueue {
  readonly jobs: string[] = [];
  worker = true;
  extraPending = 0;

  async pending(): Promise<number> {
    return this.jobs.length + this.extraPending;
  }

  async hasWorker(): Promise<boolean> {
    return this.worker;
  }

  async add(url: string): Promise<boolean> {
    if (this.jobs.includes(url)) return false;
    this.jobs.push(url);
    return true;
  }

  async close(): Promise<void> {
    // nothing to release
  }
}
