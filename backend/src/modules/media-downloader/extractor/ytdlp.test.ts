import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeSpawn } from '../test-utils';
import * as fx from './fixtures';
import type { DownloadProgress } from './types';
import { YtDlpExtractor } from './ytdlp';

const base = { ytDlpPath: '/opt/yt-dlp/bin/yt-dlp', ffmpegPath: '/usr/bin/ffmpeg', denoPath: null, proxyUrl: 'http://127.0.0.1:1', maxDurationSeconds: 14_400 };
const progress = (status: string, done: number, total: number, fmt: string) => `UTILIX_PROGRESS|${status}|${done}|${total}|NA|1000|1|${fmt}`;

describe('YtDlpExtractor', () => {
  let workDir: string;
  beforeEach(async () => {
    workDir = await mkdtemp(path.join(os.tmpdir(), 'utilix-ytdlp-'));
  });
  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it('inspects via JSON and normalizes the result', async () => {
    const { spawnFn, calls } = fakeSpawn(() => ({ stdout: [JSON.stringify(fx.youtubeVideo)] }));
    const media = await new YtDlpExtractor({ ...base, spawnFn }).inspect(new URL('https://youtu.be/abc123XYZ00'), { timeoutMs: 5000 });
    expect(media.platform).toBe('youtube');
    expect(calls[0]).toContain('--dump-single-json');
    expect(calls[0]?.at(-1)).toBe('https://youtu.be/abc123XYZ00');
  });

  it('maps yt-dlp failures to error codes and reports diagnostics server-side only', async () => {
    const diagnostics: string[] = [];
    const { spawnFn } = fakeSpawn(() => ({ stderr: ['ERROR: [youtube] x: Private video'], exitCode: 1 }));
    const extractor = new YtDlpExtractor({ ...base, spawnFn, onDiagnostics: (d) => diagnostics.push(d.stderrTail) });
    await expect(extractor.inspect(new URL('https://youtu.be/x'), { timeoutMs: 5000 })).rejects.toMatchObject({ code: 'MEDIA_PRIVATE' });
    expect(diagnostics[0]).toContain('Private video');
  });

  it('fails with EXTRACTION_FAILED on non-JSON output', async () => {
    const { spawnFn } = fakeSpawn(() => ({ stdout: ['<html>'] }));
    await expect(new YtDlpExtractor({ ...base, spawnFn }).inspect(new URL('https://youtu.be/x'), { timeoutMs: 5000 })).rejects.toMatchObject({
      code: 'EXTRACTION_FAILED',
    });
  });

  it('times out slow inspections', async () => {
    const { spawnFn } = fakeSpawn(() => ({ hang: true }));
    await expect(new YtDlpExtractor({ ...base, spawnFn }).inspect(new URL('https://youtu.be/x'), { timeoutMs: 50 })).rejects.toMatchObject({
      code: 'EXTRACTION_TIMEOUT',
    });
  });

  it('downloads and merges streams, reporting aggregated progress and returning the merged file', async () => {
    const { spawnFn } = fakeSpawn(() => ({
      stdout: [
        '[youtube] abc: Downloading webpage',
        progress('downloading', 400, 800, '137'),
        progress('finished', 800, 800, '137'),
        progress('downloading', 100, 200, '140'),
        progress('finished', 200, 200, '140'),
        'UTILIX_POSTPROCESS|started|Merger',
      ],
      files: { 'media.mp4': 'x'.repeat(1000), 'media.f137.mp4.part': 'partial' },
    }));
    const events: DownloadProgress[] = [];
    const result = await new YtDlpExtractor({ ...base, spawnFn }).download(
      {
        url: 'https://youtu.be/x',
        workDir,
        selection: { kind: 'video', formatId: '137+140', mergeContainer: 'mp4' },
        maxFileSizeBytes: 10_000,
        timeoutMs: 5000,
        expectedSizes: { '137': 800, '140': 200 },
      },
      (p) => events.push(p),
    );
    expect(result).toMatchObject({ extension: 'mp4', sizeBytes: 1000 });
    expect(path.basename(result.filePath)).toBe('media.mp4');
    expect(events.at(-1)).toMatchObject({ phase: 'processing', progress: 97 });
    expect(events.some((e) => e.phase === 'downloading' && e.progress > 80)).toBe(true);
  });

  it('kills the download when the byte watchdog exceeds the size limit', async () => {
    const { spawnFn } = fakeSpawn(() => ({ stdout: [progress('downloading', 50_000, 0, '18')], hang: true }));
    await expect(
      new YtDlpExtractor({ ...base, spawnFn }).download(
        { url: 'u', workDir, selection: { kind: 'video', formatId: '18', mergeContainer: null }, maxFileSizeBytes: 10_000, timeoutMs: 5000 },
        () => undefined,
      ),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
  });

  it('reports FILE_TOO_LARGE when yt-dlp skips a file over --max-filesize', async () => {
    const { spawnFn } = fakeSpawn(() => ({ stdout: ['[download] File is larger than max-filesize (2000 bytes > 1000 bytes). Aborting.'] }));
    await expect(
      new YtDlpExtractor({ ...base, spawnFn }).download(
        { url: 'u', workDir, selection: { kind: 'video', formatId: '18', mergeContainer: null }, maxFileSizeBytes: 1000, timeoutMs: 5000 },
        () => undefined,
      ),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
  });

  it('stops on cancellation with JOB_CANCELLED', async () => {
    const { spawnFn } = fakeSpawn(() => ({ hang: true }));
    const controller = new AbortController();
    const pending = new YtDlpExtractor({ ...base, spawnFn }).download(
      { url: 'u', workDir, selection: { kind: 'audio', formatId: '140', audioFormat: 'original' }, maxFileSizeBytes: 1000, timeoutMs: 5000, signal: controller.signal },
      () => undefined,
    );
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toMatchObject({ code: 'JOB_CANCELLED' });
  });

  it('maps download process failures', async () => {
    const { spawnFn } = fakeSpawn(() => ({ stderr: ['ERROR: Postprocessing: Conversion failed!'], exitCode: 1 }));
    await expect(
      new YtDlpExtractor({ ...base, spawnFn }).download(
        { url: 'u', workDir, selection: { kind: 'audio', formatId: '140', audioFormat: 'mp3' }, maxFileSizeBytes: 1000, timeoutMs: 5000 },
        () => undefined,
      ),
    ).rejects.toMatchObject({ code: 'PROCESSING_FAILED' });
  });

  it('returns only subtitle files for subtitle jobs', async () => {
    const { spawnFn } = fakeSpawn(() => ({ files: { 'media.en.srt': '1\n00:00:00,000 --> 00:00:01,000\nhi\n' } }));
    const result = await new YtDlpExtractor({ ...base, spawnFn }).download(
      { url: 'u', workDir, selection: { kind: 'subtitle', language: 'en', automatic: false, subtitleFormat: 'srt' }, maxFileSizeBytes: 1000, timeoutMs: 5000 },
      () => undefined,
    );
    expect(result.extension).toBe('srt');
  });

  it('fails when no output file was produced', async () => {
    const { spawnFn } = fakeSpawn(() => ({ files: { 'media.f137.mp4': 'unmerged' } }));
    await expect(
      new YtDlpExtractor({ ...base, spawnFn }).download(
        { url: 'u', workDir, selection: { kind: 'video', formatId: '137+140', mergeContainer: 'mp4' }, maxFileSizeBytes: 1000, timeoutMs: 5000 },
        () => undefined,
      ),
    ).rejects.toMatchObject({ code: 'DOWNLOAD_FAILED' });
  });

  it('reports engine versions and caches them', async () => {
    const { spawnFn, calls } = fakeSpawn((args) => ({ stdout: [args.includes('--version') && args.includes('--ignore-config') ? '2026.10.26' : 'ffmpeg version 7.1'] }));
    const extractor = new YtDlpExtractor({ ...base, spawnFn });
    expect(await extractor.engineInfo()).toEqual({ ytDlpVersion: '2026.10.26', ffmpegAvailable: true, jsRuntime: null });
    await extractor.engineInfo();
    expect(calls).toHaveLength(2); // yt-dlp + ffmpeg once; deno not configured
  });
});
