import type { MediaErrorCode, MediaJobStatus } from '@utilix/shared';
import { ACTIVE_STATUSES, allowedSources, isActive, TERMINAL_STATUSES } from './job-state';

export type MediaJobKind = 'video' | 'audio' | 'subtitle';

export interface MediaJobRecord {
  id: string;
  accessTokenHash: string;
  clientKey: string;
  kind: MediaJobKind;
  mediaUrl: string;
  platform: string;
  extractorKey: string;
  title: string | null;
  formatId: string;
  options: Record<string, unknown> | null;
  status: MediaJobStatus;
  progress: number;
  downloadedBytes: number | null;
  totalBytes: number | null;
  speedBps: number | null;
  etaSeconds: number | null;
  outputKey: string | null;
  outputFilename: string | null;
  mimeType: string | null;
  fileSize: number | null;
  errorCode: MediaErrorCode | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  expiresAt: Date | null;
}

export type NewMediaJob = Pick<
  MediaJobRecord,
  'id' | 'accessTokenHash' | 'clientKey' | 'kind' | 'mediaUrl' | 'platform' | 'extractorKey' | 'title' | 'formatId' | 'options'
>;

export type JobPatch = Partial<
  Pick<
    MediaJobRecord,
    | 'progress'
    | 'downloadedBytes'
    | 'totalBytes'
    | 'speedBps'
    | 'etaSeconds'
    | 'outputKey'
    | 'outputFilename'
    | 'mimeType'
    | 'fileSize'
    | 'errorCode'
    | 'errorMessage'
    | 'startedAt'
    | 'completedAt'
    | 'expiresAt'
  >
>;

/** Persistence port for download jobs. Status changes are conditional (compare-and-set). */
export interface MediaJobRepository {
  create(job: NewMediaJob): Promise<MediaJobRecord>;
  findById(id: string): Promise<MediaJobRecord | null>;
  countActiveByClient(clientKey: string): Promise<number>;
  /** Moves the job to `to` only if its current status allows it. Returns false otherwise. */
  transition(id: string, to: MediaJobStatus, patch?: JobPatch): Promise<boolean>;
  /** Updates progress fields (and `downloading`/`processing` status) only while the job is active. */
  updateProgress(id: string, status: 'downloading' | 'processing', patch: JobPatch): Promise<boolean>;
  findExpiredCompleted(now: Date, limit: number): Promise<MediaJobRecord[]>;
  /** Active jobs not updated since `before` (crashed/stalled workers). */
  findStaleActive(before: Date, limit: number): Promise<MediaJobRecord[]>;
  deleteFinishedBefore(before: Date): Promise<number>;
}

// -------------------------------------------------------------------------------------------------
// Prisma implementation (MySQL `tools_db`)
// -------------------------------------------------------------------------------------------------

/** Minimal structural type of the generated Prisma delegate we use (keeps this file testable). */
interface PrismaJobDelegate {
  create(args: { data: Record<string, unknown> }): Promise<Record<string, unknown>>;
  findUnique(args: { where: { id: string } }): Promise<Record<string, unknown> | null>;
  count(args: { where: Record<string, unknown> }): Promise<number>;
  updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  findMany(args: { where: Record<string, unknown>; take: number; orderBy?: Record<string, unknown> }): Promise<Record<string, unknown>[]>;
  deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>;
}

const toNumber = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function fromRow(row: Record<string, unknown>): MediaJobRecord {
  return {
    id: String(row.id),
    accessTokenHash: String(row.accessTokenHash),
    clientKey: String(row.clientKey),
    kind: row.kind as MediaJobKind,
    mediaUrl: String(row.mediaUrl),
    platform: String(row.platform),
    extractorKey: String(row.extractorKey),
    title: (row.title as string | null) ?? null,
    formatId: String(row.formatId),
    options: (row.options as Record<string, unknown> | null) ?? null,
    status: row.status as MediaJobStatus,
    progress: Number(row.progress ?? 0),
    downloadedBytes: toNumber(row.downloadedBytes),
    totalBytes: toNumber(row.totalBytes),
    speedBps: toNumber(row.speedBps),
    etaSeconds: toNumber(row.etaSeconds),
    outputKey: (row.outputKey as string | null) ?? null,
    outputFilename: (row.outputFilename as string | null) ?? null,
    mimeType: (row.mimeType as string | null) ?? null,
    fileSize: toNumber(row.fileSize),
    errorCode: (row.errorCode as MediaErrorCode | null) ?? null,
    errorMessage: (row.errorMessage as string | null) ?? null,
    createdAt: row.createdAt as Date,
    updatedAt: row.updatedAt as Date,
    startedAt: (row.startedAt as Date | null) ?? null,
    completedAt: (row.completedAt as Date | null) ?? null,
    expiresAt: (row.expiresAt as Date | null) ?? null,
  };
}

function toData(patch: JobPatch): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    data[key] =
      (key === 'downloadedBytes' || key === 'totalBytes' || key === 'fileSize') && typeof value === 'number'
        ? BigInt(Math.round(value))
        : key === 'etaSeconds' && typeof value === 'number'
          ? Math.round(value)
          : value;
  }
  return data;
}

export class PrismaMediaJobRepository implements MediaJobRepository {
  private readonly jobs: PrismaJobDelegate;

  constructor(delegate: PrismaJobDelegate) {
    this.jobs = delegate;
  }

  async create(job: NewMediaJob): Promise<MediaJobRecord> {
    return fromRow(await this.jobs.create({ data: { ...job, options: job.options ?? undefined, status: 'queued' } }));
  }

  async findById(id: string): Promise<MediaJobRecord | null> {
    const row = await this.jobs.findUnique({ where: { id } });
    return row ? fromRow(row) : null;
  }

  countActiveByClient(clientKey: string): Promise<number> {
    return this.jobs.count({ where: { clientKey, status: { in: [...ACTIVE_STATUSES] } } });
  }

  async transition(id: string, to: MediaJobStatus, patch: JobPatch = {}): Promise<boolean> {
    const result = await this.jobs.updateMany({
      where: { id, status: { in: allowedSources(to) } },
      data: { ...toData(patch), status: to },
    });
    return result.count > 0;
  }

  async updateProgress(id: string, status: 'downloading' | 'processing', patch: JobPatch): Promise<boolean> {
    const result = await this.jobs.updateMany({
      where: { id, status: { in: [...ACTIVE_STATUSES] } },
      data: { ...toData(patch), status },
    });
    return result.count > 0;
  }

  async findExpiredCompleted(now: Date, limit: number): Promise<MediaJobRecord[]> {
    const rows = await this.jobs.findMany({ where: { status: 'completed', expiresAt: { lt: now } }, take: limit });
    return rows.map(fromRow);
  }

  async findStaleActive(before: Date, limit: number): Promise<MediaJobRecord[]> {
    const rows = await this.jobs.findMany({
      where: { status: { in: [...ACTIVE_STATUSES] }, updatedAt: { lt: before } },
      take: limit,
      orderBy: { updatedAt: 'asc' },
    });
    return rows.map(fromRow);
  }

  async deleteFinishedBefore(before: Date): Promise<number> {
    const result = await this.jobs.deleteMany({
      where: { status: { in: ['failed', 'cancelled', 'expired'] }, updatedAt: { lt: before } },
    });
    return result.count;
  }
}

// -------------------------------------------------------------------------------------------------
// In-memory implementation (tests and local experiments only)
// -------------------------------------------------------------------------------------------------

export class InMemoryMediaJobRepository implements MediaJobRepository {
  readonly rows = new Map<string, MediaJobRecord>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async create(job: NewMediaJob): Promise<MediaJobRecord> {
    const now = this.now();
    const record: MediaJobRecord = {
      ...job,
      status: 'queued',
      progress: 0,
      downloadedBytes: null,
      totalBytes: null,
      speedBps: null,
      etaSeconds: null,
      outputKey: null,
      outputFilename: null,
      mimeType: null,
      fileSize: null,
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
      expiresAt: null,
    };
    this.rows.set(job.id, record);
    return { ...record };
  }

  async findById(id: string): Promise<MediaJobRecord | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  async countActiveByClient(clientKey: string): Promise<number> {
    return [...this.rows.values()].filter((r) => r.clientKey === clientKey && isActive(r.status)).length;
  }

  async transition(id: string, to: MediaJobStatus, patch: JobPatch = {}): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || !allowedSources(to).includes(row.status)) return false;
    this.rows.set(id, { ...row, ...stripUndefined(patch), status: to, updatedAt: this.now() });
    return true;
  }

  async updateProgress(id: string, status: 'downloading' | 'processing', patch: JobPatch): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || !isActive(row.status)) return false;
    this.rows.set(id, { ...row, ...stripUndefined(patch), status, updatedAt: this.now() });
    return true;
  }

  async findExpiredCompleted(now: Date, limit: number): Promise<MediaJobRecord[]> {
    return [...this.rows.values()]
      .filter((r) => r.status === 'completed' && r.expiresAt !== null && r.expiresAt < now)
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async findStaleActive(before: Date, limit: number): Promise<MediaJobRecord[]> {
    return [...this.rows.values()]
      .filter((r) => isActive(r.status) && r.updatedAt < before)
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async deleteFinishedBefore(before: Date): Promise<number> {
    let count = 0;
    for (const [id, row] of this.rows) {
      if (TERMINAL_STATUSES.includes(row.status) && row.status !== 'completed' && row.updatedAt < before) {
        this.rows.delete(id);
        count += 1;
      }
    }
    return count;
  }
}

function stripUndefined(patch: JobPatch): JobPatch {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as JobPatch;
}
