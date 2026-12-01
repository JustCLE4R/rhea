import {
  API_BASE_PATH,
  type AudioTargetFormat,
  type CreateMediaJobRequest,
  MEDIA_DOWNLOADER_BASE,
  type MediaDownloadOption,
  type MediaErrorCode,
  type MediaJob,
  mediaJobSchema,
  type MediaJobStatus,
  type SubtitleOutputFormat,
  type SubtitleTrack,
} from '@utilix/shared';
import { z } from 'zod';
import { formatBytes } from '@/lib/format';

/** Pure helpers for the Media Downloader UI (no React, no network). */

// -------------------------------------------------------------------------------------------------
// URL input
// -------------------------------------------------------------------------------------------------

export interface UrlCheck {
  /** Normalized URL to send, or '' when the input is empty/invalid. */
  url: string;
  error: string | null;
}

/**
 * Light client-side check so obvious typos get instant feedback. The server does the real
 * validation (DNS, private addresses, supported sites). Bare hosts get `https://` prepended.
 */
export function checkUrlInput(raw: string): UrlCheck {
  const text = raw.trim();
  if (text === '') return { url: '', error: null };
  if (text.length > 2048) return { url: '', error: 'This link is too long.' };
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { url: '', error: 'This doesn’t look like a valid link.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { url: '', error: 'Only http:// and https:// links are supported.' };
  }
  if (!url.hostname.includes('.')) return { url: '', error: 'This doesn’t look like a valid link.' };
  return { url: url.href, error: null };
}

// -------------------------------------------------------------------------------------------------
// Formatting
// -------------------------------------------------------------------------------------------------

export function formatDuration(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return null;
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

export function formatCompactCount(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return null;
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

export function formatEta(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s left`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min left`;
  return `${(seconds / 3600).toFixed(1)} h left`;
}

export function formatSpeed(bytesPerSecond: number | null | undefined): string | null {
  if (bytesPerSecond === null || bytesPerSecond === undefined || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return null;
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function sizeLabel(option: Pick<MediaDownloadOption, 'fileSize' | 'fileSizeIsEstimate'>): string {
  if (option.fileSize === null) return 'Size unknown';
  return `${option.fileSizeIsEstimate ? '≈ ' : ''}${formatBytes(option.fileSize)}`;
}

/** "12 MB of 40 MB · 2.1 MB/s · 15 s left" (only the parts that are known). */
export function jobProgressText(job: Pick<MediaJob, 'status' | 'downloadedBytes' | 'totalBytes' | 'speed' | 'eta'>): string | null {
  if (job.status === 'processing') return 'Merging / converting…';
  if (job.status !== 'downloading') return null;
  const parts: string[] = [];
  if (job.downloadedBytes !== null) {
    parts.push(job.totalBytes ? `${formatBytes(job.downloadedBytes)} of ${formatBytes(job.totalBytes)}` : formatBytes(job.downloadedBytes));
  }
  const speed = formatSpeed(job.speed);
  if (speed) parts.push(speed);
  const eta = formatEta(job.eta);
  if (eta) parts.push(eta);
  return parts.length > 0 ? parts.join(' · ') : null;
}

// -------------------------------------------------------------------------------------------------
// Options & requests
// -------------------------------------------------------------------------------------------------

export function splitOptions(options: readonly MediaDownloadOption[]): { video: MediaDownloadOption[]; audio: MediaDownloadOption[] } {
  return {
    video: options.filter((o) => o.kind === 'video'),
    audio: options.filter((o) => o.kind === 'audio'),
  };
}

export const AUDIO_TARGETS: readonly { value: AudioTargetFormat; label: string }[] = [
  { value: 'original', label: 'Original (no re-encode)' },
  { value: 'mp3', label: 'MP3' },
  { value: 'm4a', label: 'M4A (AAC)' },
  { value: 'opus', label: 'Opus' },
  { value: 'flac', label: 'FLAC' },
  { value: 'wav', label: 'WAV' },
];

export const SUBTITLE_FORMATS: readonly { value: SubtitleOutputFormat; label: string }[] = [
  { value: 'srt', label: 'SRT' },
  { value: 'vtt', label: 'WebVTT' },
];

export interface SubtitleChoice {
  value: string;
  label: string;
  language: string;
  automatic: boolean;
}

/** Select-friendly subtitle choices; manual tracks first, auto-generated ones labelled. */
export function subtitleChoices(tracks: readonly SubtitleTrack[]): SubtitleChoice[] {
  return tracks.map((t) => ({
    value: `${t.automatic ? 'auto' : 'manual'}:${t.language}`,
    label: `${t.name ?? t.language}${t.automatic ? ' (auto-generated)' : ''}`,
    language: t.language,
    automatic: t.automatic,
  }));
}

export type Selection =
  | { tab: 'video'; formatId: string }
  | { tab: 'audio'; formatId: string; audioFormat: AudioTargetFormat }
  | { tab: 'subtitle'; choice: SubtitleChoice; subtitleFormat: SubtitleOutputFormat };

export function buildJobRequest(mediaId: string, selection: Selection): CreateMediaJobRequest {
  switch (selection.tab) {
    case 'video':
      return { kind: 'video', mediaId, formatId: selection.formatId };
    case 'audio':
      return { kind: 'audio', mediaId, formatId: selection.formatId, audioFormat: selection.audioFormat };
    case 'subtitle':
      return {
        kind: 'subtitle',
        mediaId,
        language: selection.choice.language,
        automatic: selection.choice.automatic,
        subtitleFormat: selection.subtitleFormat,
      };
  }
}

// -------------------------------------------------------------------------------------------------
// Jobs
// -------------------------------------------------------------------------------------------------

export const STATUS_LABELS: Readonly<Record<MediaJobStatus, string>> = {
  queued: 'Queued',
  inspecting: 'Preparing',
  downloading: 'Downloading',
  processing: 'Processing',
  completed: 'Ready',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export function isActiveStatus(status: MediaJobStatus): boolean {
  return status === 'queued' || status === 'inspecting' || status === 'downloading' || status === 'processing';
}

/** Same-origin link to the finished file (token in the query so a plain `<a download>` works). */
export function fileUrl(jobId: string, token: string): string {
  return `${API_BASE_PATH}${MEDIA_DOWNLOADER_BASE}/jobs/${encodeURIComponent(jobId)}/file?token=${encodeURIComponent(token)}`;
}

/** Same-origin thumbnail proxied by the server (the CSP blocks remote images; no IP leak to CDNs). */
export function thumbnailUrl(mediaId: string): string {
  return `${API_BASE_PATH}${MEDIA_DOWNLOADER_BASE}/thumbnails/${encodeURIComponent(mediaId)}`;
}

/** Poll faster while bytes are moving, slower while waiting in the queue. */
export function pollDelayMs(statuses: readonly MediaJobStatus[]): number {
  return statuses.some((s) => s === 'downloading' || s === 'processing' || s === 'inspecting') ? 1000 : 2500;
}

// -------------------------------------------------------------------------------------------------
// Job persistence (pure serialization / validation — DOM storage stays in index.tsx)
// -------------------------------------------------------------------------------------------------

export const MEDIA_JOBS_STORAGE_KEY = 'tools:media-downloader:jobs:v1';
export const MAX_PERSISTED_JOBS = 20;

const persistedJobSchema = z.object({
  job: mediaJobSchema,
  token: z.string().min(1).max(256),
  label: z.string().min(1).max(256),
});

export type PersistedJob = z.infer<typeof persistedJobSchema>;

function isJobExpired(job: Pick<MediaJob, 'status' | 'expiresAt'>, nowMs: number): boolean {
  if (job.status === 'expired') return true;
  if (!job.expiresAt) return false;
  const expiresMs = Date.parse(job.expiresAt);
  return Number.isFinite(expiresMs) && expiresMs <= nowMs;
}

/**
 * Parses and validates saved jobs from localStorage JSON. Drops malformed entries,
 * expired jobs, and duplicates so corrupted storage never breaks the tool.
 */
export function parsePersistedJobs(raw: string | null, nowMs = Date.now()): PersistedJob[] {
  if (!raw) return [];
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsedJson)) return [];

  const seen = new Set<string>();
  const valid: PersistedJob[] = [];
  for (const item of parsedJson) {
    if (valid.length >= MAX_PERSISTED_JOBS) break;
    const result = persistedJobSchema.safeParse(item);
    if (!result.success) continue;
    const entry = result.data;
    if (seen.has(entry.job.jobId) || isJobExpired(entry.job, nowMs)) continue;
    seen.add(entry.job.jobId);
    valid.push(entry);
  }
  return valid;
}

/** Serializes live/recent jobs for localStorage, capped to `MAX_PERSISTED_JOBS`. */
export function serializePersistedJobs(jobs: readonly PersistedJob[]): string {
  return JSON.stringify(
    jobs.slice(0, MAX_PERSISTED_JOBS).map(({ job, token, label }) => ({ job, token, label })),
  );
}

// -------------------------------------------------------------------------------------------------
// Errors
// -------------------------------------------------------------------------------------------------

const HINTS: Partial<Record<MediaErrorCode, string>> = {
  INVALID_URL: 'Check the link and try again.',
  UNSUPPORTED_PLATFORM: 'Try a link from YouTube, TikTok, X, Reddit, Vimeo, Instagram or a similar site.',
  PRIVATE_URL_NOT_ALLOWED: 'Only public internet addresses can be used.',
  MEDIA_PRIVATE: 'Only public media can be downloaded.',
  AUTHENTICATION_REQUIRED: 'Only public media can be downloaded; sign-in is not supported.',
  AGE_RESTRICTED: 'Age-restricted media needs sign-in, which is not supported.',
  PLAYLIST_NOT_SUPPORTED: 'Open a single video and copy its link instead.',
  INSPECTION_EXPIRED: 'Inspect the link again, then start the download.',
  RATE_LIMITED: 'Wait a minute before trying again.',
  TOO_MANY_ACTIVE_JOBS: 'Wait for a download to finish, or cancel one.',
  QUEUE_FULL: 'The server is busy. Try again in a few minutes.',
  SERVICE_DISABLED: 'The server-side downloader is offline right now.',
  EXTRACTION_FAILED: 'The site may have changed or be blocking the server. Try again later.',
  EXTRACTION_TIMEOUT: 'The site responded too slowly. Try again later.',
  FILE_TOO_LARGE: 'Pick a lower quality or an audio-only option.',
  STORAGE_LIMIT_EXCEEDED: 'The server is out of space. Try again later.',
};

export interface FriendlyError {
  message: string;
  hint: string | null;
}

/** Turns an RFC 9457 problem (or a network failure) into UI text. Server `detail` is already client-safe. */
export function friendlyError(problem: { code?: string; detail?: string; title?: string; status?: number } | null): FriendlyError {
  if (!problem) {
    return { message: 'Could not reach the Utilix server.', hint: 'Check your connection and try again.' };
  }
  const code = problem.code as MediaErrorCode | undefined;
  const message = problem.detail ?? problem.title ?? 'Something went wrong.';
  return { message, hint: (code && HINTS[code]) ?? null };
}

/** Message for media that was inspected but cannot be downloaded. */
export function unavailableMessage(code: MediaErrorCode | null): string {
  switch (code) {
    case 'DRM_PROTECTED':
      return 'This media is DRM-protected and cannot be downloaded.';
    case 'LIVE_NOT_SUPPORTED':
      return 'Live streams can’t be downloaded. Try again after the stream has ended.';
    case 'MEDIA_UNAVAILABLE':
      return 'This media isn’t available yet (for example, an upcoming premiere).';
    case 'DURATION_LIMIT_EXCEEDED':
      return 'This media is longer than the server allows.';
    case 'AUTHENTICATION_REQUIRED':
    case 'MEDIA_PRIVATE':
      return 'This media requires signing in, which isn’t supported.';
    default:
      return 'No downloadable formats were found for this media.';
  }
}
