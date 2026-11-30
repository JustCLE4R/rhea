import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { runProcess, type RunResult, type SpawnFn } from '../../../infra/runner';
import { MediaError } from '../errors';
import { isKnownMediaExtension } from '../files';
import type { DownloadProgress, DownloadRequest, DownloadResult, EngineInfo, InspectedMedia, InspectOptions, MediaExtractor } from './types';
import { buildDownloadArgs, buildInspectArgs, buildVersionArgs, OUTPUT_BASENAME, type YtDlpRuntimeConfig } from './ytdlp-args';
import { classifyYtDlpError } from './ytdlp-errors';
import { normalizeYtDlpInfo } from './ytdlp-normalize';
import { parseProgressLine, ProgressAggregator } from './ytdlp-progress';

export interface YtDlpExtractorConfig extends YtDlpRuntimeConfig {
  ytDlpPath: string;
  maxDurationSeconds: number;
  /** Max bytes of `--dump-single-json` output kept in memory. */
  maxMetadataBytes?: number;
  spawnFn?: SpawnFn;
  /** Receives raw stderr of failed runs for server-side logs (never sent to clients). */
  onDiagnostics?: (info: { operation: 'inspect' | 'download'; exitCode: number | null; stderrTail: string; durationMs: number }) => void;
}

const SUBTITLE_EXTENSIONS = new Set(['vtt', 'srt', 'ass', 'ttml', 'srv1', 'srv2', 'srv3', 'json3']);

export class YtDlpExtractor implements MediaExtractor {
  readonly id = 'ytdlp';
  private readonly config: YtDlpExtractorConfig;
  private engineInfoCache: { value: EngineInfo; at: number } | null = null;

  constructor(config: YtDlpExtractorConfig) {
    this.config = config;
  }

  private failure(operation: 'inspect' | 'download', result: RunResult): MediaError {
    this.config.onDiagnostics?.({ operation, exitCode: result.exitCode, stderrTail: result.stderrTail, durationMs: result.durationMs });
    if (result.aborted) return new MediaError('JOB_CANCELLED');
    if (result.timedOut) return new MediaError('EXTRACTION_TIMEOUT');
    if (result.outputLimitExceeded) return new MediaError('EXTRACTION_FAILED', 'The media information is too large to process.');
    return classifyYtDlpError(result.stderrTail, operation);
  }

  async inspect(url: URL, options: InspectOptions): Promise<InspectedMedia> {
    const result = await runProcess({
      command: this.config.ytDlpPath,
      args: buildInspectArgs(url.href, this.config),
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      collectStdout: true,
      maxStdoutBytes: this.config.maxMetadataBytes ?? 32 * 1024 * 1024,
      spawnFn: this.config.spawnFn,
    });
    if (result.exitCode !== 0 || result.aborted || result.timedOut || result.outputLimitExceeded) {
      throw this.failure('inspect', result);
    }
    let json: unknown;
    try {
      json = JSON.parse(result.stdout);
    } catch {
      this.config.onDiagnostics?.({ operation: 'inspect', exitCode: 0, stderrTail: 'stdout was not JSON', durationMs: result.durationMs });
      throw new MediaError('EXTRACTION_FAILED');
    }
    return normalizeYtDlpInfo(json, url.href, {
      ffmpegAvailable: this.config.ffmpegPath !== null,
      maxDurationSeconds: this.config.maxDurationSeconds,
    });
  }

  async download(request: DownloadRequest, onProgress: (progress: DownloadProgress) => void): Promise<DownloadResult> {
    const formatId = request.selection.kind === 'subtitle' ? null : request.selection.formatId;
    const aggregator = new ProgressAggregator(formatId, request.expectedSizes);
    const internal = new AbortController();
    let oversized = false;
    const outputTail: string[] = [];
    const abortFromParent = () => internal.abort();
    request.signal?.addEventListener('abort', abortFromParent, { once: true });
    if (request.signal?.aborted) internal.abort();

    const onLine = (line: string) => {
      const parsed = parseProgressLine(line);
      if (!parsed) {
        outputTail.push(line.slice(0, 500));
        if (outputTail.length > 40) outputTail.shift();
        return;
      }
      const progress = aggregator.update(parsed);
      // Watchdog: `--max-filesize` only works when the size is known up front.
      if (progress.downloadedBytes !== null && progress.downloadedBytes > request.maxFileSizeBytes && !oversized) {
        oversized = true;
        internal.abort();
        return;
      }
      onProgress(progress);
    };

    let result: RunResult;
    try {
      result = await runProcess({
        command: this.config.ytDlpPath,
        args: buildDownloadArgs(request.url, request.workDir, request.selection, request.maxFileSizeBytes, this.config),
        timeoutMs: request.timeoutMs,
        signal: internal.signal,
        cwd: request.workDir,
        onStdoutLine: onLine,
        onStderrLine: onLine,
        spawnFn: this.config.spawnFn,
      });
    } finally {
      request.signal?.removeEventListener('abort', abortFromParent);
    }

    if (oversized) throw new MediaError('FILE_TOO_LARGE');
    if (result.exitCode !== 0 || result.aborted || result.timedOut) throw this.failure('download', result);

    const output = await this.findOutputFile(request.workDir, request.selection.kind === 'subtitle');
    if (!output) {
      // yt-dlp exits 0 and writes nothing when the known size exceeds --max-filesize.
      if (outputTail.some((line) => /max-filesize/i.test(line))) throw new MediaError('FILE_TOO_LARGE');
      if (request.selection.kind === 'subtitle') throw new MediaError('UNSUPPORTED_FORMAT', 'The requested subtitles are not available.');
      this.config.onDiagnostics?.({ operation: 'download', exitCode: 0, stderrTail: outputTail.join('\n'), durationMs: result.durationMs });
      throw new MediaError('DOWNLOAD_FAILED');
    }
    if (output.sizeBytes > request.maxFileSizeBytes) throw new MediaError('FILE_TOO_LARGE');
    return output;
  }

  /** Locates the single final file yt-dlp produced, ignoring partial/intermediate files. */
  private async findOutputFile(workDir: string, subtitles: boolean): Promise<DownloadResult | null> {
    const root = await realpath(workDir);
    const entries = await readdir(root, { withFileTypes: true });
    const candidates: DownloadResult[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue; // ignores symlinks and directories
      const name = entry.name;
      if (!name.startsWith(`${OUTPUT_BASENAME}.`) || /\.(part|ytdl|temp|tmp)$/i.test(name) || /\.part-Frag\d+/i.test(name)) continue;
      if (/\.f[\w-]+\.\w+$/.test(name)) continue; // unmerged intermediate stream (media.f137.mp4)
      const extension = path.extname(name).slice(1).toLowerCase();
      const isSubtitle = SUBTITLE_EXTENSIONS.has(extension);
      if (subtitles !== isSubtitle || !isKnownMediaExtension(extension)) continue;
      const filePath = path.join(root, name);
      const info = await stat(filePath);
      candidates.push({ filePath, extension, sizeBytes: info.size });
    }
    candidates.sort((a, b) => b.sizeBytes - a.sizeBytes);
    return candidates[0] ?? null;
  }

  async engineInfo(): Promise<EngineInfo> {
    if (this.engineInfoCache && Date.now() - this.engineInfoCache.at < 10 * 60_000) return this.engineInfoCache.value;
    const firstLine = async (command: string | null, args: string[]): Promise<string | null> => {
      if (!command) return null;
      try {
        const r = await runProcess({ command, args, timeoutMs: 15_000, collectStdout: true, maxStdoutBytes: 64 * 1024, spawnFn: this.config.spawnFn });
        return r.exitCode === 0 ? (r.stdout.split(/\r?\n/)[0]?.trim() ?? null) || null : null;
      } catch {
        return null;
      }
    };
    const [ytDlpVersion, ffmpeg, deno] = await Promise.all([
      firstLine(this.config.ytDlpPath, buildVersionArgs()),
      firstLine(this.config.ffmpegPath, ['-hide_banner', '-version']),
      firstLine(this.config.denoPath, ['--version']),
    ]);
    const value: EngineInfo = { ytDlpVersion, ffmpegAvailable: ffmpeg !== null, jsRuntime: deno };
    this.engineInfoCache = { value, at: Date.now() };
    return value;
  }
}
