import path from 'node:path';
import type { DownloadSelection } from './types';

/**
 * Pure yt-dlp argument builders. Arguments are always an array (never a shell string), the URL
 * always comes last after `--` (so it can never be parsed as an option), user config files are
 * ignored, cookies are never used, and the generic "any web page" extractor is disabled.
 */

export interface YtDlpRuntimeConfig {
  /** Loopback egress proxy that enforces the SSRF policy for every connection. */
  proxyUrl: string;
  ffmpegPath: string | null;
  denoPath: string | null;
  socketTimeoutSeconds?: number;
}

export const PROGRESS_PREFIX = 'UTILIX_PROGRESS';
export const POSTPROCESS_PREFIX = 'UTILIX_POSTPROCESS';

/** Output template base: the on-disk name is always `media.<ext>` inside the job directory. */
export const OUTPUT_BASENAME = 'media';

function commonArgs(config: YtDlpRuntimeConfig): string[] {
  const args = [
    '--ignore-config',
    '--no-cache-dir',
    '--no-cookies',
    '--no-cookies-from-browser',
    '--no-playlist',
    '--use-extractors',
    'default,-generic',
    '--proxy',
    config.proxyUrl,
    '--socket-timeout',
    String(config.socketTimeoutSeconds ?? 20),
    '--extractor-retries',
    '2',
  ];
  if (config.denoPath) args.push('--js-runtimes', `deno:${config.denoPath}`);
  if (config.ffmpegPath) args.push('--ffmpeg-location', config.ffmpegPath);
  return args;
}

export function buildInspectArgs(url: string, config: YtDlpRuntimeConfig): string[] {
  return [...commonArgs(config), '--dump-single-json', '--skip-download', '--', url];
}

/** Container for merging separate video/audio streams without re-encoding. */
export function mergeContainerFor(videoExt: string, audioExt: string): string {
  const v = videoExt.toLowerCase();
  const a = audioExt.toLowerCase();
  if ((v === 'mp4' || v === 'm4v') && (a === 'm4a' || a === 'mp4' || a === 'aac')) return 'mp4';
  if (v === 'webm' && (a === 'webm' || a === 'weba' || a === 'opus')) return 'webm';
  return 'mkv';
}

export function buildDownloadArgs(
  url: string,
  workDir: string,
  selection: DownloadSelection,
  maxFileSizeBytes: number,
  config: YtDlpRuntimeConfig,
): string[] {
  const args = [
    ...commonArgs(config),
    '--retries',
    '3',
    '--fragment-retries',
    '5',
    '--concurrent-fragments',
    '1',
    // yt-dlp's own downloader for every protocol, so all traffic goes through --proxy and
    // ffmpeg never opens network connections (it only merges/converts local files).
    '--downloader',
    'native',
    '--newline',
    '--progress',
    '--no-mtime',
    '--max-filesize',
    String(maxFileSizeBytes),
    '--progress-template',
    `download:${PROGRESS_PREFIX}|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.format_id)s`,
    '--progress-template',
    `postprocess:${POSTPROCESS_PREFIX}|%(progress.status)s|%(progress.postprocessor)s`,
    '-o',
    path.join(workDir, `${OUTPUT_BASENAME}.%(ext)s`),
  ];

  switch (selection.kind) {
    case 'video':
      args.push('-f', selection.formatId);
      if (selection.mergeContainer) args.push('--merge-output-format', selection.mergeContainer);
      break;
    case 'audio':
      args.push('-f', selection.formatId);
      if (selection.audioFormat !== 'original') {
        args.push('--extract-audio', '--audio-format', selection.audioFormat, '--audio-quality', '0');
      }
      break;
    case 'subtitle':
      args.push(
        '--skip-download',
        selection.automatic ? '--write-auto-subs' : '--write-subs',
        '--sub-langs',
        selection.language,
        '--sub-format',
        `${selection.subtitleFormat}/best`,
      );
      if (config.ffmpegPath) args.push('--convert-subs', selection.subtitleFormat);
      break;
  }

  args.push('--', url);
  return args;
}

export function buildVersionArgs(): string[] {
  return ['--ignore-config', '--version'];
}
