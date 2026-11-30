import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type EgressProxy, startEgressProxy } from '../../infra/egress-proxy';
import { YtDlpExtractor } from './extractor/ytdlp';

/**
 * OPTIONAL live smoke test against real public media. Skipped unless MEDIA_DOWNLOADER_SMOKE=1.
 * Needs yt-dlp (+ ffmpeg, Deno) on PATH or via MEDIA_DOWNLOADER_*_PATH:
 *   MEDIA_DOWNLOADER_SMOKE=1 pnpm --filter @utilix/backend test:smoke
 * The production images ship without dev dependencies, so on the server use the end-to-end
 * curl smoke check in docs/agent/05-deployment-and-infra.md (§ Media Downloader) instead.
 * Platforms change often; a failure here means "update yt-dlp", not necessarily a code bug.
 */
const enabled = process.env.MEDIA_DOWNLOADER_SMOKE === '1';
const SMOKE_URL = process.env.MEDIA_DOWNLOADER_SMOKE_URL ?? 'https://www.youtube.com/watch?v=jNQXAC9IVRw'; // "Me at the zoo" (19 s)

describe.skipIf(!enabled)('media downloader live smoke test', () => {
  let proxy: EgressProxy;
  let workDir: string;
  let extractor: YtDlpExtractor;

  beforeAll(async () => {
    proxy = await startEgressProxy();
    workDir = await mkdtemp(path.join(os.tmpdir(), 'utilix-smoke-'));
    extractor = new YtDlpExtractor({
      ytDlpPath: process.env.MEDIA_DOWNLOADER_YTDLP_PATH ?? 'yt-dlp',
      ffmpegPath: process.env.MEDIA_DOWNLOADER_FFMPEG_PATH ?? 'ffmpeg',
      denoPath: process.env.MEDIA_DOWNLOADER_DENO_PATH ?? null,
      proxyUrl: proxy.url,
      maxDurationSeconds: 3600,
    });
  });

  afterAll(async () => {
    await proxy.close();
    await rm(workDir, { recursive: true, force: true });
  });

  it('reports engine versions', async () => {
    const info = await extractor.engineInfo();
    expect(info.ytDlpVersion).toMatch(/^\d{4}\.\d{2}\.\d{2}/);
  });

  it('inspects public media through the egress proxy', { timeout: 120_000 }, async () => {
    const media = await extractor.inspect(new URL(SMOKE_URL), { timeoutMs: 90_000 });
    expect(media.downloadable).toBe(true);
    expect(media.options.length).toBeGreaterThan(0);
  });

  it('downloads the smallest audio option', { timeout: 300_000 }, async () => {
    const media = await extractor.inspect(new URL(SMOKE_URL), { timeoutMs: 90_000 });
    const audio = media.options.filter((o) => o.kind === 'audio').sort((a, b) => (a.fileSize ?? 1e12) - (b.fileSize ?? 1e12))[0];
    expect(audio).toBeDefined();
    const result = await extractor.download(
      {
        url: SMOKE_URL,
        workDir,
        selection: { kind: 'audio', formatId: audio?.formatId ?? 'bestaudio', audioFormat: 'original' },
        maxFileSizeBytes: 50 * 1024 * 1024,
        timeoutMs: 240_000,
      },
      () => undefined,
    );
    expect(result.sizeBytes).toBeGreaterThan(10_000);
  });
});
