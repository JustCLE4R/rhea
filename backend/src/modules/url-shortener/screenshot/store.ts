import type { Redis } from 'ioredis';
import { shotKey, type ShotRecord } from './heuristics';

/**
 * Where finished screenshots live (design §2): Redis, with TTLs, so there are no files and no cleanup job.
 * The worker writes; the API reads. A failure marker keeps a failing site from being retried on every visit.
 */

export const SHOT_TTL_SECONDS = 7 * 24 * 3600;
export const SHOT_FAILURE_TTL_SECONDS = 15 * 60;
/** Counters live a little longer than their hour so a slow clock never revives a finished one. */
const CAP_TTL_SECONDS = 2 * 3600;

export interface ShotStore {
  getRecord(targetUrl: string): Promise<ShotRecord | null>;
  getImage(targetUrl: string): Promise<Buffer | null>;
  save(targetUrl: string, record: ShotRecord, webp: Buffer): Promise<void>;
  markFailed(targetUrl: string): Promise<void>;
  hasFailed(targetUrl: string): Promise<boolean>;
  /** Screenshots started in the hour `now` falls in. */
  hourCount(now: number): Promise<number>;
  /** Counts one more start in this hour and returns the new total. */
  countStart(now: number): Promise<number>;
}

const hourBucket = (now: number) => Math.floor(now / 3_600_000);

function parseRecord(raw: string | null): ShotRecord | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ShotRecord>;
    if (
      (value.state === 'ok' || value.state === 'challenge' || value.state === 'blank' || value.state === 'error') &&
      typeof value.takenAt === 'number' &&
      typeof value.finalUrl === 'string'
    ) {
      return { state: value.state, takenAt: value.takenAt, finalUrl: value.finalUrl, status: typeof value.status === 'number' ? value.status : null };
    }
  } catch {
    // fall through
  }
  return null;
}

export class RedisShotStore implements ShotStore {
  private readonly redis: Redis;

  constructor(redis: Redis) {
    this.redis = redis;
  }

  async getRecord(targetUrl: string): Promise<ShotRecord | null> {
    return parseRecord(await this.redis.get(`shot:meta:${shotKey(targetUrl)}`));
  }

  async getImage(targetUrl: string): Promise<Buffer | null> {
    return this.redis.getBuffer(`shot:img:${shotKey(targetUrl)}`);
  }

  async save(targetUrl: string, record: ShotRecord, webp: Buffer): Promise<void> {
    const key = shotKey(targetUrl);
    // Image first, so a visible record never points at a missing image.
    await this.redis.set(`shot:img:${key}`, webp, 'EX', SHOT_TTL_SECONDS);
    await this.redis.set(`shot:meta:${key}`, JSON.stringify(record), 'EX', SHOT_TTL_SECONDS);
    await this.redis.del(`shot:fail:${key}`);
  }

  async markFailed(targetUrl: string): Promise<void> {
    await this.redis.set(`shot:fail:${shotKey(targetUrl)}`, '1', 'EX', SHOT_FAILURE_TTL_SECONDS);
  }

  async hasFailed(targetUrl: string): Promise<boolean> {
    return (await this.redis.exists(`shot:fail:${shotKey(targetUrl)}`)) === 1;
  }

  async hourCount(now: number): Promise<number> {
    return Number((await this.redis.get(`shot:cap:${hourBucket(now)}`)) ?? 0);
  }

  async countStart(now: number): Promise<number> {
    const key = `shot:cap:${hourBucket(now)}`;
    const total = await this.redis.incr(key);
    if (total === 1) await this.redis.expire(key, CAP_TTL_SECONDS);
    return total;
  }
}

/** In-memory store for tests (and nothing else). */
export class MemoryShotStore implements ShotStore {
  readonly records = new Map<string, ShotRecord>();
  readonly images = new Map<string, Buffer>();
  readonly failures = new Set<string>();
  readonly counters = new Map<number, number>();

  async getRecord(targetUrl: string): Promise<ShotRecord | null> {
    return this.records.get(shotKey(targetUrl)) ?? null;
  }

  async getImage(targetUrl: string): Promise<Buffer | null> {
    return this.images.get(shotKey(targetUrl)) ?? null;
  }

  async save(targetUrl: string, record: ShotRecord, webp: Buffer): Promise<void> {
    const key = shotKey(targetUrl);
    this.images.set(key, webp);
    this.records.set(key, record);
    this.failures.delete(key);
  }

  async markFailed(targetUrl: string): Promise<void> {
    this.failures.add(shotKey(targetUrl));
  }

  async hasFailed(targetUrl: string): Promise<boolean> {
    return this.failures.has(shotKey(targetUrl));
  }

  async hourCount(now: number): Promise<number> {
    return this.counters.get(hourBucket(now)) ?? 0;
  }

  async countStart(now: number): Promise<number> {
    const bucket = hourBucket(now);
    const total = (this.counters.get(bucket) ?? 0) + 1;
    this.counters.set(bucket, total);
    return total;
  }
}
