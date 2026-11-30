import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalMediaStorage, StorageKeyError } from './storage';

describe('LocalMediaStorage', () => {
  let root: string;
  let storage: LocalMediaStorage;
  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'utilix-storage-'));
    storage = new LocalMediaStorage(root);
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('creates isolated workspaces and finalizes to an opaque key, removing intermediates', async () => {
    const jobId = randomUUID();
    const dir = await storage.prepareWorkspace(jobId);
    await writeFile(path.join(dir, 'media.mp4'), 'final');
    await writeFile(path.join(dir, 'media.f137.mp4.part'), 'partial');
    const { key, sizeBytes } = await storage.finalize(jobId, path.join(dir, 'media.mp4'));
    expect(key).toBe(`${jobId}/media.mp4`);
    expect(sizeBytes).toBe(5);
    expect(await storage.stat(key)).toEqual({ sizeBytes: 5 });
    expect(await storage.usageBytes()).toBe(5);
    const chunks: Buffer[] = [];
    for await (const chunk of storage.createReadStream(key, { start: 1, end: 3 })) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('ina');
  });

  it('re-preparing a workspace wipes previous partial files (idempotent retries)', async () => {
    const jobId = randomUUID();
    const dir = await storage.prepareWorkspace(jobId);
    await writeFile(path.join(dir, 'media.mp4.part'), 'x');
    await storage.prepareWorkspace(jobId);
    expect(await storage.usageBytes()).toBe(0);
  });

  it.each(['../etc/passwd', `${randomUUID()}/../../x.mp4`, `${randomUUID()}/sub/media.mp4`, 'not-a-uuid/media.mp4', `${randomUUID()}/evil.sh`, `${randomUUID()}/media.mp4/x`])(
    'rejects unsafe key %s',
    async (key) => {
      await expect(storage.stat(key)).rejects.toBeInstanceOf(StorageKeyError);
      expect(() => storage.createReadStream(key)).toThrow(StorageKeyError);
    },
  );

  it('rejects invalid job ids for workspace operations', async () => {
    await expect(storage.prepareWorkspace('../../tmp')).rejects.toBeInstanceOf(StorageKeyError);
    await expect(storage.remove('..')).rejects.toBeInstanceOf(StorageKeyError);
  });

  it('refuses to finalize a file outside the workspace (including via symlink)', async () => {
    const jobId = randomUUID();
    const dir = await storage.prepareWorkspace(jobId);
    const outside = path.join(root, 'secret.txt');
    await writeFile(outside, 'secret');
    await expect(storage.finalize(jobId, outside)).rejects.toBeInstanceOf(StorageKeyError);
    try {
      await symlink(outside, path.join(dir, 'media.mp4'));
    } catch {
      return; // symlinks need privileges on Windows; the realpath check is covered above
    }
    await expect(storage.finalize(jobId, path.join(dir, 'media.mp4'))).rejects.toBeInstanceOf(StorageKeyError);
    expect(await readFile(outside, 'utf8')).toBe('secret');
  });

  it('lists job directories, removes them and reports free space', async () => {
    const jobId = randomUUID();
    await storage.prepareWorkspace(jobId);
    expect((await storage.listJobDirectories()).map((d) => d.jobId)).toEqual([jobId]);
    await storage.remove(jobId);
    expect(await storage.listJobDirectories()).toEqual([]);
    expect(await storage.stat(`${jobId}/media.mp4`)).toBeNull();
    expect(await storage.freeBytes()).toBeGreaterThan(0);
  });
});
