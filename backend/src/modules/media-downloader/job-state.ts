import type { MediaJobStatus } from '@utilix/shared';

/**
 * Download job state machine.
 *
 *   queued → inspecting → downloading → processing → completed → expired
 *      └──────────┴────────────┴─────────────┴──→ failed | cancelled
 *
 * `downloading → processing → downloading` is allowed because yt-dlp downloads the video and
 * audio streams one after the other and may post-process in between.
 */
const TRANSITIONS: Readonly<Record<MediaJobStatus, readonly MediaJobStatus[]>> = {
  queued: ['inspecting', 'downloading', 'failed', 'cancelled'],
  inspecting: ['downloading', 'processing', 'failed', 'cancelled'],
  downloading: ['processing', 'completed', 'failed', 'cancelled'],
  processing: ['downloading', 'completed', 'failed', 'cancelled'],
  completed: ['expired'],
  failed: [],
  cancelled: [],
  expired: [],
};

export const ACTIVE_STATUSES: readonly MediaJobStatus[] = ['queued', 'inspecting', 'downloading', 'processing'];
export const TERMINAL_STATUSES: readonly MediaJobStatus[] = ['completed', 'failed', 'cancelled', 'expired'];

export function canTransition(from: MediaJobStatus, to: MediaJobStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** States a job may be in for the conditional update `from → to` (used as a WHERE clause). */
export function allowedSources(to: MediaJobStatus): MediaJobStatus[] {
  return (Object.keys(TRANSITIONS) as MediaJobStatus[]).filter((from) => canTransition(from, to));
}

export function isActive(status: MediaJobStatus): boolean {
  return ACTIVE_STATUSES.includes(status);
}

export class InvalidTransitionError extends Error {
  constructor(from: MediaJobStatus, to: MediaJobStatus) {
    super(`Invalid job transition ${from} → ${to}.`);
    this.name = 'InvalidTransitionError';
  }
}

export function assertTransition(from: MediaJobStatus, to: MediaJobStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}
