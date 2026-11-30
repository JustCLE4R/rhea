import { POSTPROCESS_PREFIX, PROGRESS_PREFIX } from './ytdlp-args';
import type { DownloadProgress } from './types';

/** Parses one line printed by our `--progress-template`s. yt-dlp prints `NA` for missing values. */

export type ProgressLine =
  | {
      type: 'download';
      status: string;
      downloadedBytes: number | null;
      totalBytes: number | null;
      totalBytesEstimate: number | null;
      speed: number | null;
      eta: number | null;
      formatId: string | null;
    }
  | { type: 'postprocess'; status: string; postprocessor: string | null };

function num(value: string | undefined): number | null {
  if (value === undefined || value === '' || value === 'NA' || value === 'None') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function str(value: string | undefined): string | null {
  return value === undefined || value === '' || value === 'NA' ? null : value;
}

export function parseProgressLine(line: string): ProgressLine | null {
  const trimmed = line.trim();
  if (trimmed.startsWith(`${PROGRESS_PREFIX}|`)) {
    const [, status = '', downloaded, total, estimate, speed, eta, formatId] = trimmed.split('|');
    return {
      type: 'download',
      status,
      downloadedBytes: num(downloaded),
      totalBytes: num(total),
      totalBytesEstimate: num(estimate),
      speed: num(speed),
      eta: num(eta),
      formatId: str(formatId),
    };
  }
  if (trimmed.startsWith(`${POSTPROCESS_PREFIX}|`)) {
    const [, status = '', postprocessor] = trimmed.split('|');
    return { type: 'postprocess', status, postprocessor: str(postprocessor) };
  }
  return null;
}

interface StreamState {
  downloaded: number;
  total: number | null;
  finished: boolean;
}

/**
 * Aggregates per-stream progress into one overall figure. yt-dlp downloads the video and audio
 * streams of a `137+140` selection one after another, each restarting at 0%.
 * Downloading maps to 0–95%, post-processing (merge/convert) to 95–99%, completion to 100%.
 */
export class ProgressAggregator {
  private readonly streams = new Map<string, StreamState>();
  private readonly expected: readonly string[];
  private readonly expectedSizes: Readonly<Record<string, number | null>>;
  private phase: DownloadProgress['phase'] = 'downloading';

  constructor(formatId: string | null, expectedSizes: Readonly<Record<string, number | null>> = {}) {
    this.expected = formatId ? formatId.split('+') : [];
    this.expectedSizes = expectedSizes;
  }

  update(line: ProgressLine): DownloadProgress {
    if (line.type === 'postprocess') {
      this.phase = 'processing';
      return this.snapshot(null, null);
    }
    this.phase = 'downloading';
    const key = line.formatId ?? this.expected[this.streams.size] ?? 'default';
    const state = this.streams.get(key) ?? { downloaded: 0, total: null, finished: false };
    state.downloaded = line.downloadedBytes ?? state.downloaded;
    state.total = line.totalBytes ?? line.totalBytesEstimate ?? state.total ?? this.expectedSizes[key] ?? null;
    if (line.status === 'finished') {
      state.finished = true;
      state.total = Math.max(state.total ?? 0, state.downloaded);
      state.downloaded = state.total;
    }
    this.streams.set(key, state);
    return this.snapshot(line.speed, line.eta);
  }

  private snapshot(speed: number | null, eta: number | null): DownloadProgress {
    const keys = new Set([...this.expected, ...this.streams.keys()]);
    const streamCount = Math.max(keys.size, 1);
    let downloaded = 0;
    let total: number | null = 0;
    let fractionSum = 0;
    for (const key of keys) {
      const state = this.streams.get(key);
      const streamTotal = state?.total ?? this.expectedSizes[key] ?? null;
      downloaded += state?.downloaded ?? 0;
      total = total === null || streamTotal === null ? null : total + streamTotal;
      if (state?.finished) fractionSum += 1;
      else if (state && streamTotal) fractionSum += Math.min(state.downloaded / streamTotal, 1);
    }
    const downloadFraction = total ? Math.min(downloaded / total, 1) : fractionSum / streamCount;
    const progress = this.phase === 'processing' ? 97 : Math.round(downloadFraction * 95 * 10) / 10;
    return {
      phase: this.phase,
      progress,
      downloadedBytes: downloaded > 0 ? Math.round(downloaded) : null,
      totalBytes: total ? Math.round(total) : null,
      speed: speed === null ? null : Math.round(speed),
      eta: eta === null ? null : Math.round(eta),
    };
  }
}
