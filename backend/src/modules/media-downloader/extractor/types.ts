import type { AudioTargetFormat, MediaInfo, SubtitleOutputFormat } from '@utilix/shared';

/** Normalized inspection result produced by an extractor (the API adds `mediaId`/`expiresAt`). */
export type InspectedMedia = Omit<MediaInfo, 'mediaId' | 'expiresAt'>;

export interface InspectOptions {
  timeoutMs: number;
  signal?: AbortSignal;
}

export type DownloadSelection =
  | { kind: 'video'; formatId: string; mergeContainer: string | null }
  | { kind: 'audio'; formatId: string; audioFormat: AudioTargetFormat }
  | { kind: 'subtitle'; language: string; automatic: boolean; subtitleFormat: SubtitleOutputFormat };

export interface DownloadRequest {
  url: string;
  /** Per-job directory the extractor may write into (and nothing else). */
  workDir: string;
  selection: DownloadSelection;
  maxFileSizeBytes: number;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Known/estimated size per source format id, for overall progress across merged streams. */
  expectedSizes?: Readonly<Record<string, number | null>>;
}

export interface DownloadProgress {
  phase: 'downloading' | 'processing';
  /** 0–100 overall. */
  progress: number;
  downloadedBytes: number | null;
  totalBytes: number | null;
  speed: number | null;
  eta: number | null;
}

export interface DownloadResult {
  /** Absolute path of the final file, inside `workDir`. */
  filePath: string;
  extension: string;
  sizeBytes: number;
}

export interface EngineInfo {
  ytDlpVersion: string | null;
  ffmpegAvailable: boolean;
  jsRuntime: string | null;
}

/**
 * Extraction engine abstraction. yt-dlp is the only implementation today; a second engine
 * (e.g. an official platform API) only has to implement this interface.
 *
 * There is no `supports(url)` pre-check on purpose: whether a URL is supported is decided by
 * the engine during `inspect` (yt-dlp's extractor matching), which avoids a second, drifting
 * list of URL patterns.
 *
 * Both calls honour `signal` (cancellation) and `timeoutMs`, and throw `MediaError`.
 */
export interface MediaExtractor {
  readonly id: string;
  inspect(url: URL, options: InspectOptions): Promise<InspectedMedia>;
  download(request: DownloadRequest, onProgress: (progress: DownloadProgress) => void): Promise<DownloadResult>;
  engineInfo(): Promise<EngineInfo>;
}
