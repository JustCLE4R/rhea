import { z } from 'zod';

/**
 * Media Downloader API contracts (`/api/v1/media-downloader/*`).
 * The backend validates requests with these schemas; the frontend parses responses with them.
 */

export const MEDIA_DOWNLOADER_BASE = '/media-downloader';

/** Header carrying the per-job access token for JSON job endpoints. */
export const MEDIA_JOB_TOKEN_HEADER = 'x-job-token';

/** Machine-readable error codes returned in RFC 9457 `code`. */
export const mediaErrorCodeSchema = z.enum([
  'INVALID_URL',
  'UNSUPPORTED_PLATFORM',
  'PRIVATE_URL_NOT_ALLOWED',
  'MEDIA_NOT_FOUND',
  'MEDIA_UNAVAILABLE',
  'MEDIA_PRIVATE',
  'AUTHENTICATION_REQUIRED',
  'GEO_RESTRICTED',
  'AGE_RESTRICTED',
  'DRM_PROTECTED',
  'LIVE_NOT_SUPPORTED',
  'PLAYLIST_NOT_SUPPORTED',
  'DURATION_LIMIT_EXCEEDED',
  'UNSUPPORTED_FORMAT',
  'INSPECTION_EXPIRED',
  'EXTRACTION_FAILED',
  'DOWNLOAD_FAILED',
  'PROCESSING_FAILED',
  'FILE_TOO_LARGE',
  'RATE_LIMITED',
  'QUEUE_FULL',
  'TOO_MANY_ACTIVE_JOBS',
  'JOB_NOT_FOUND',
  'JOB_NOT_READY',
  'JOB_EXPIRED',
  'JOB_CANCELLED',
  'JOB_FAILED',
  'STORAGE_LIMIT_EXCEEDED',
  'EXTRACTION_TIMEOUT',
  'SERVICE_DISABLED',
  'INTERNAL_ERROR',
]);
export type MediaErrorCode = z.infer<typeof mediaErrorCodeSchema>;

// ---------------------------------------------------------------------------
// Inspect
// ---------------------------------------------------------------------------

export const inspectMediaRequestSchema = z.object({
  url: z.string().trim().min(1, 'URL is required.').max(2048, 'URL is too long.'),
});
export type InspectMediaRequest = z.infer<typeof inspectMediaRequestSchema>;

export const mediaFormatTypeSchema = z.enum(['video', 'audio', 'video-only']);
export type MediaFormatType = z.infer<typeof mediaFormatTypeSchema>;

/** One source format reported by the extractor (`video` = muxed video+audio). */
export const mediaFormatSchema = z.object({
  formatId: z.string(),
  type: mediaFormatTypeSchema,
  extension: z.string(),
  protocol: z.string().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  resolution: z.string().nullable(),
  fps: z.number().nullable(),
  videoCodec: z.string().nullable(),
  audioCodec: z.string().nullable(),
  bitrateKbps: z.number().nullable(),
  audioChannels: z.number().int().nullable(),
  sampleRate: z.number().int().nullable(),
  language: z.string().nullable(),
  dynamicRange: z.string().nullable(),
  note: z.string().nullable(),
  fileSize: z.number().int().nullable(),
  fileSizeIsEstimate: z.boolean(),
  /** False when the format is DRM-protected or needs a transport the sandbox doesn't allow. */
  downloadable: z.boolean(),
});
export type MediaFormat = z.infer<typeof mediaFormatSchema>;

/** A ready-to-use selection (`formatId` may join a video-only and an audio-only stream with `+`). */
export const mediaDownloadOptionSchema = z.object({
  formatId: z.string(),
  kind: z.enum(['video', 'audio']),
  label: z.string(),
  extension: z.string(),
  height: z.number().int().nullable(),
  fps: z.number().nullable(),
  videoCodec: z.string().nullable(),
  audioCodec: z.string().nullable(),
  requiresMerge: z.boolean(),
  fileSize: z.number().int().nullable(),
  fileSizeIsEstimate: z.boolean(),
});
export type MediaDownloadOption = z.infer<typeof mediaDownloadOptionSchema>;

export const subtitleTrackSchema = z.object({
  language: z.string(),
  name: z.string().nullable(),
  automatic: z.boolean(),
  formats: z.array(z.string()),
});
export type SubtitleTrack = z.infer<typeof subtitleTrackSchema>;

export const mediaInfoSchema = z.object({
  /** Opaque handle for `POST /jobs`, valid until `expiresAt`. */
  mediaId: z.string(),
  expiresAt: z.iso.datetime(),
  platform: z.string(),
  platformName: z.string(),
  extractorKey: z.string(),
  id: z.string().nullable(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  originalUrl: z.string(),
  canonicalUrl: z.string().nullable(),
  uploader: z.string().nullable(),
  uploaderUrl: z.string().nullable(),
  thumbnail: z.string().nullable(),
  duration: z.number().nullable(),
  uploadDate: z.string().nullable(),
  viewCount: z.number().int().nullable(),
  likeCount: z.number().int().nullable(),
  ageLimit: z.number().int().nullable(),
  availability: z.string().nullable(),
  requiresAuthentication: z.boolean(),
  downloadable: z.boolean(),
  /** Why `downloadable` is false (e.g. `DRM_PROTECTED`), otherwise null. */
  unavailableReason: mediaErrorCodeSchema.nullable(),
  formats: z.array(mediaFormatSchema),
  options: z.array(mediaDownloadOptionSchema),
  subtitles: z.array(subtitleTrackSchema),
});
export type MediaInfo = z.infer<typeof mediaInfoSchema>;

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export const audioTargetFormatSchema = z.enum(['original', 'm4a', 'mp3', 'opus', 'wav', 'flac']);
export type AudioTargetFormat = z.infer<typeof audioTargetFormatSchema>;

export const subtitleOutputFormatSchema = z.enum(['vtt', 'srt']);
export type SubtitleOutputFormat = z.infer<typeof subtitleOutputFormatSchema>;

const FORMAT_ID = /^[A-Za-z0-9_.-]{1,64}(\+[A-Za-z0-9_.-]{1,64})?$/;

export const createMediaJobRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('video'),
    mediaId: z.string().min(1).max(64),
    formatId: z.string().regex(FORMAT_ID, 'Invalid format id.'),
  }),
  z.object({
    kind: z.literal('audio'),
    mediaId: z.string().min(1).max(64),
    formatId: z.string().regex(FORMAT_ID, 'Invalid format id.'),
    audioFormat: audioTargetFormatSchema.default('original'),
  }),
  z.object({
    kind: z.literal('subtitle'),
    mediaId: z.string().min(1).max(64),
    language: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/, 'Invalid subtitle language.'),
    automatic: z.boolean().default(false),
    subtitleFormat: subtitleOutputFormatSchema.default('vtt'),
  }),
]);
export type CreateMediaJobRequest = z.infer<typeof createMediaJobRequestSchema>;

export const mediaJobStatusSchema = z.enum([
  'queued',
  'inspecting',
  'downloading',
  'processing',
  'completed',
  'failed',
  'cancelled',
  'expired',
]);
export type MediaJobStatus = z.infer<typeof mediaJobStatusSchema>;

export const createMediaJobResponseSchema = z.object({
  jobId: z.string(),
  /** Bearer token for this job; shown once. Send as `x-job-token` (or `?token=` for the file). */
  accessToken: z.string(),
  status: mediaJobStatusSchema,
});
export type CreateMediaJobResponse = z.infer<typeof createMediaJobResponseSchema>;

export const mediaJobSchema = z.object({
  jobId: z.string(),
  kind: z.enum(['video', 'audio', 'subtitle']),
  status: mediaJobStatusSchema,
  platform: z.string(),
  title: z.string().nullable(),
  formatId: z.string(),
  progress: z.number().min(0).max(100),
  downloadedBytes: z.number().int().nullable(),
  totalBytes: z.number().int().nullable(),
  speed: z.number().nullable(),
  eta: z.number().int().nullable(),
  fileName: z.string().nullable(),
  fileSize: z.number().int().nullable(),
  mimeType: z.string().nullable(),
  error: z.object({ code: mediaErrorCodeSchema, message: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
});
export type MediaJob = z.infer<typeof mediaJobSchema>;

// ---------------------------------------------------------------------------
// Platforms & health
// ---------------------------------------------------------------------------

export const mediaPlatformSchema = z.object({
  id: z.string(),
  name: z.string(),
  domains: z.array(z.string()),
  notes: z.string().nullable(),
});
export type MediaPlatform = z.infer<typeof mediaPlatformSchema>;

export const mediaPlatformsResponseSchema = z.object({
  platforms: z.array(mediaPlatformSchema),
  /** Any other site supported by the extraction engine is accepted too (generic web pages are not). */
  otherSitesSupported: z.boolean(),
});
export type MediaPlatformsResponse = z.infer<typeof mediaPlatformsResponseSchema>;

export const mediaDownloaderHealthSchema = z.object({
  status: z.enum(['ok', 'degraded', 'disabled']),
  queue: z.object({ waiting: z.number().int(), active: z.number().int(), workers: z.number().int() }).nullable(),
  engine: z
    .object({
      ytDlpVersion: z.string().nullable(),
      ffmpegAvailable: z.boolean(),
      jsRuntime: z.string().nullable(),
      checkedAt: z.iso.datetime(),
    })
    .nullable(),
  timestamp: z.iso.datetime(),
});
export type MediaDownloaderHealth = z.infer<typeof mediaDownloaderHealthSchema>;
