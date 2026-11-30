import { createReadStream } from 'node:fs';
import { mkdir, readdir, realpath, rm, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';

/**
 * Storage for job workspaces and finished files. Local disk today (the shared `/data/tmp`
 * volume mounted into both the API and worker containers); the interface is shaped so an
 * S3-compatible backend can implement it later (keys are opaque, reads are streams).
 *
 * Layout: `<root>/jobs/<jobId>/` — yt-dlp writes temporary and final files there; on finalize
 * everything except the final file is removed. Keys look like `<jobId>/media.mp4` and are never
 * shown to clients.
 */
export interface MediaStorage {
  /** Creates (or wipes and recreates) the job's private working directory; returns its absolute path. */
  prepareWorkspace(jobId: string): Promise<string>;
  /** Keeps only `filePath` in the workspace and returns its storage key. */
  finalize(jobId: string, filePath: string): Promise<{ key: string; sizeBytes: number }>;
  stat(key: string): Promise<{ sizeBytes: number } | null>;
  createReadStream(key: string, range?: { start: number; end: number }): Readable;
  remove(jobId: string): Promise<void>;
  /** Job ids that have a directory, with its last modification time. */
  listJobDirectories(): Promise<{ jobId: string; modifiedAt: Date }[]>;
  usageBytes(): Promise<number>;
  freeBytes(): Promise<number | null>;
}

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FILE_NAME = /^media(?:\.[A-Za-z0-9_-]{1,32})*\.[A-Za-z0-9]{1,8}$/;

export class StorageKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageKeyError';
  }
}

function assertJobId(jobId: string): void {
  if (!JOB_ID.test(jobId)) throw new StorageKeyError('Invalid job id.');
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export class LocalMediaStorage implements MediaStorage {
  private readonly jobsRoot: string;

  constructor(root: string) {
    this.jobsRoot = path.resolve(root, 'jobs');
  }

  private jobDir(jobId: string): string {
    assertJobId(jobId);
    return path.join(this.jobsRoot, jobId);
  }

  /** Resolves a key to an absolute path, rejecting anything that could escape the job directory. */
  private resolveKey(key: string): string {
    const [jobId, fileName, ...rest] = key.split('/');
    if (!jobId || !fileName || rest.length > 0 || !FILE_NAME.test(fileName)) throw new StorageKeyError('Invalid storage key.');
    const full = path.join(this.jobDir(jobId), fileName);
    if (!isInside(this.jobsRoot, full)) throw new StorageKeyError('Invalid storage key.');
    return full;
  }

  async prepareWorkspace(jobId: string): Promise<string> {
    const dir = this.jobDir(jobId);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  async finalize(jobId: string, filePath: string): Promise<{ key: string; sizeBytes: number }> {
    const dir = await realpath(this.jobDir(jobId));
    const file = await realpath(filePath);
    const fileName = path.basename(file);
    if (path.dirname(file) !== dir || !FILE_NAME.test(fileName)) throw new StorageKeyError('Output file is outside the job workspace.');
    for (const entry of await readdir(dir)) {
      if (entry !== fileName) await rm(path.join(dir, entry), { recursive: true, force: true });
    }
    const info = await stat(file);
    return { key: `${jobId}/${fileName}`, sizeBytes: info.size };
  }

  async stat(key: string): Promise<{ sizeBytes: number } | null> {
    try {
      const info = await stat(this.resolveKey(key));
      return info.isFile() ? { sizeBytes: info.size } : null;
    } catch (err) {
      if (err instanceof StorageKeyError) throw err;
      return null;
    }
  }

  createReadStream(key: string, range?: { start: number; end: number }): Readable {
    return createReadStream(this.resolveKey(key), range ? { start: range.start, end: range.end } : {});
  }

  async remove(jobId: string): Promise<void> {
    await rm(this.jobDir(jobId), { recursive: true, force: true });
  }

  async listJobDirectories(): Promise<{ jobId: string; modifiedAt: Date }[]> {
    let entries: string[];
    try {
      entries = await readdir(this.jobsRoot);
    } catch {
      return [];
    }
    const out: { jobId: string; modifiedAt: Date }[] = [];
    for (const name of entries) {
      if (!JOB_ID.test(name)) continue;
      try {
        out.push({ jobId: name, modifiedAt: (await stat(path.join(this.jobsRoot, name))).mtime });
      } catch {
        /* removed concurrently */
      }
    }
    return out;
  }

  async usageBytes(): Promise<number> {
    let total = 0;
    for (const { jobId } of await this.listJobDirectories()) {
      try {
        for (const entry of await readdir(this.jobDir(jobId), { withFileTypes: true })) {
          if (entry.isFile()) total += (await stat(path.join(this.jobDir(jobId), entry.name))).size;
        }
      } catch {
        /* removed concurrently */
      }
    }
    return total;
  }

  async freeBytes(): Promise<number | null> {
    try {
      await mkdir(this.jobsRoot, { recursive: true });
      const info = await statfs(this.jobsRoot);
      return Number(info.bavail) * Number(info.bsize);
    } catch {
      return null;
    }
  }
}
