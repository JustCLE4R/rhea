import type { BackendEnv } from '../../config/env';

/** Media Downloader settings derived from validated env (shared by API and worker). */
export interface MediaDownloaderConfig {
  storagePath: string;
  ytDlpPath: string;
  ffmpegPath: string | null;
  denoPath: string | null;
  maxFileSizeBytes: number;
  maxDurationSeconds: number;
  maxConcurrentJobs: number;
  maxQueuedJobs: number;
  maxJobsPerClient: number;
  inspectConcurrency: number;
  inspectTimeoutMs: number;
  jobTimeoutMs: number;
  inspectionTtlSeconds: number;
  fileTtlMs: number;
  cleanupIntervalMs: number;
  jobRetentionMs: number;
  storageMaxBytes: number;
  minFreeDiskBytes: number;
  rateLimitInspect: number;
  rateLimitJobs: number;
  rateLimitWindowMs: number;
  egressPorts: number[];
}

const MB = 1024 * 1024;

export function mediaConfigFromEnv(env: BackendEnv): MediaDownloaderConfig {
  return {
    storagePath: env.MEDIA_DOWNLOADER_STORAGE_PATH,
    ytDlpPath: env.MEDIA_DOWNLOADER_YTDLP_PATH,
    ffmpegPath: env.MEDIA_DOWNLOADER_FFMPEG_PATH,
    denoPath: env.MEDIA_DOWNLOADER_DENO_PATH,
    maxFileSizeBytes: env.MEDIA_DOWNLOADER_MAX_FILE_SIZE_MB * MB,
    maxDurationSeconds: env.MEDIA_DOWNLOADER_MAX_DURATION_SECONDS,
    maxConcurrentJobs: env.MEDIA_DOWNLOADER_MAX_CONCURRENT_JOBS,
    maxQueuedJobs: env.MEDIA_DOWNLOADER_MAX_QUEUED_JOBS,
    maxJobsPerClient: env.MEDIA_DOWNLOADER_MAX_JOBS_PER_CLIENT,
    inspectConcurrency: env.MEDIA_DOWNLOADER_INSPECT_CONCURRENCY,
    inspectTimeoutMs: env.MEDIA_DOWNLOADER_INSPECT_TIMEOUT_SECONDS * 1000,
    jobTimeoutMs: env.MEDIA_DOWNLOADER_JOB_TIMEOUT_SECONDS * 1000,
    inspectionTtlSeconds: env.MEDIA_DOWNLOADER_INSPECTION_TTL_MINUTES * 60,
    fileTtlMs: env.MEDIA_DOWNLOADER_FILE_TTL_MINUTES * 60_000,
    cleanupIntervalMs: env.MEDIA_DOWNLOADER_CLEANUP_INTERVAL_MINUTES * 60_000,
    jobRetentionMs: env.MEDIA_DOWNLOADER_JOB_RETENTION_DAYS * 86_400_000,
    storageMaxBytes: env.MEDIA_DOWNLOADER_STORAGE_MAX_MB * MB,
    minFreeDiskBytes: env.MEDIA_DOWNLOADER_MIN_FREE_DISK_MB * MB,
    rateLimitInspect: env.MEDIA_DOWNLOADER_RATE_LIMIT_INSPECT,
    rateLimitJobs: env.MEDIA_DOWNLOADER_RATE_LIMIT_JOBS,
    rateLimitWindowMs: env.MEDIA_DOWNLOADER_RATE_LIMIT_WINDOW_SECONDS * 1000,
    egressPorts: env.MEDIA_DOWNLOADER_EGRESS_PORTS,
  };
}
