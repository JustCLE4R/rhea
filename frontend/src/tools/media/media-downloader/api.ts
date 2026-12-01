import {
  API_BASE_PATH,
  type CreateMediaJobRequest,
  type CreateMediaJobResponse,
  createMediaJobResponseSchema,
  MEDIA_DOWNLOADER_BASE,
  MEDIA_JOB_TOKEN_HEADER,
  type MediaDownloaderHealth,
  mediaDownloaderHealthSchema,
  type MediaInfo,
  mediaInfoSchema,
  type MediaJob,
  mediaJobSchema,
} from '@utilix/shared';
import { apiFetch, ApiError } from '@/lib/api-client';
import { type FriendlyError, friendlyError } from './logic';

/** Thin client for `/api/v1/media-downloader/*` (same origin; schemas from @utilix/shared). */

const base = MEDIA_DOWNLOADER_BASE;
const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Health answers 503 with a valid body when degraded/disabled, so read it without apiFetch. */
export async function fetchHealth(signal?: AbortSignal): Promise<MediaDownloaderHealth | null> {
  try {
    const response = await fetch(`${API_BASE_PATH}${base}/health`, { signal, headers: { Accept: 'application/json' } });
    const parsed = mediaDownloaderHealthSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function inspectMedia(url: string, signal?: AbortSignal): Promise<MediaInfo> {
  return apiFetch(`${base}/inspect`, mediaInfoSchema, { ...json({ url }), signal });
}

export function createJob(request: CreateMediaJobRequest): Promise<CreateMediaJobResponse> {
  return apiFetch(`${base}/jobs`, createMediaJobResponseSchema, json(request));
}

export function getJob(jobId: string, token: string): Promise<MediaJob> {
  return apiFetch(`${base}/jobs/${encodeURIComponent(jobId)}`, mediaJobSchema, {
    headers: { [MEDIA_JOB_TOKEN_HEADER]: token },
  });
}

export function cancelOrDeleteJob(jobId: string, token: string): Promise<MediaJob> {
  return apiFetch(`${base}/jobs/${encodeURIComponent(jobId)}`, mediaJobSchema, {
    method: 'DELETE',
    headers: { [MEDIA_JOB_TOKEN_HEADER]: token },
  });
}

/** Maps any thrown value from the calls above to UI text. */
export function toFriendlyError(err: unknown): FriendlyError {
  if (err instanceof ApiError) return friendlyError(err.problem);
  return friendlyError(null);
}

export function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}
