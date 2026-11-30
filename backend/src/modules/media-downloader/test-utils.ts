import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import type { SpawnFn } from '../../infra/runner';
import type { MediaDownloaderConfig } from './config';

/** Test helpers (not used in production code). */

export const testConfig = (overrides: Partial<MediaDownloaderConfig> = {}): MediaDownloaderConfig => ({
  storagePath: '/tmp/utilix-test',
  ytDlpPath: '/opt/yt-dlp/bin/yt-dlp',
  ffmpegPath: '/usr/bin/ffmpeg',
  denoPath: null,
  maxFileSizeBytes: 500 * 1024 * 1024,
  maxDurationSeconds: 4 * 3600,
  maxConcurrentJobs: 2,
  maxQueuedJobs: 10,
  maxJobsPerClient: 2,
  inspectConcurrency: 2,
  inspectTimeoutMs: 60_000,
  jobTimeoutMs: 30 * 60_000,
  inspectionTtlSeconds: 1800,
  fileTtlMs: 60 * 60_000,
  cleanupIntervalMs: 15 * 60_000,
  jobRetentionMs: 7 * 86_400_000,
  storageMaxBytes: 10 * 1024 * 1024 * 1024,
  minFreeDiskBytes: 0,
  rateLimitInspect: 10,
  rateLimitJobs: 5,
  rateLimitWindowMs: 60_000,
  egressPorts: [80, 443],
  ...overrides,
});

export const silentLogger = { info: () => undefined, warn: () => undefined, error: () => undefined };

export interface FakeRun {
  stdout?: string[];
  stderr?: string[];
  exitCode?: number;
  /** Files to create, relative to the `-o` directory, before exiting. */
  files?: Record<string, string>;
  /** Never exit on its own (for timeout/cancel tests). */
  hang?: boolean;
  delayMs?: number;
}

/** A fake `spawn` that scripts yt-dlp runs. Records every invocation's arguments. */
export function fakeSpawn(script: (args: readonly string[]) => FakeRun): { spawnFn: SpawnFn; calls: string[][] } {
  const calls: string[][] = [];
  const spawnFn: SpawnFn = (_command, args) => {
    calls.push([...args]);
    const run = script(args);
    const child = new EventEmitter() as ChildProcess & EventEmitter;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    Object.assign(child, { stdout, stderr, pid: undefined, exitCode: null, killed: false });
    let finished = false;
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (finished) return;
      finished = true;
      Object.assign(child, { exitCode: code });
      stdout.end();
      stderr.end();
      setImmediate(() => child.emit('close', code, signal));
    };
    child.kill = ((signal?: NodeJS.Signals | number) => {
      finish(null, (typeof signal === 'string' ? signal : 'SIGTERM'));
      return true;
    }) as ChildProcess['kill'];

    setTimeout(() => {
      const outIndex = args.indexOf('-o');
      const outDir = outIndex >= 0 ? path.dirname(args[outIndex + 1] ?? '') : null;
      for (const line of run.stdout ?? []) stdout.write(`${line}\n`);
      for (const line of run.stderr ?? []) stderr.write(`${line}\n`);
      if (outDir) for (const [name, content] of Object.entries(run.files ?? {})) writeFileSync(path.join(outDir, name), content);
      if (!run.hang) finish(run.exitCode ?? 0, null);
    }, run.delayMs ?? 1);
    return child;
  };
  return { spawnFn, calls };
}
