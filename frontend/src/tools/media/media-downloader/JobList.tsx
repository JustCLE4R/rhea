import type { MediaJob } from '@utilix/shared';
import { Ban, CheckCircle2, Clock, Download, Loader2, Trash2, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatBytes } from '@/lib/format';
import { fileUrl, isActiveStatus, jobProgressText, STATUS_LABELS } from './logic';

export interface TrackedJob {
  job: MediaJob;
  /** Per-job bearer token, persisted in browser storage until the job expires or is dismissed. */
  token: string;
  /** What the user picked, e.g. "1080p · MP4 · H.264 + AAC". */
  label: string;
  /** Set when the job could no longer be loaded (expired/deleted on the server). */
  lostMessage?: string;
  busy?: boolean;
}

function StatusBadge({ job }: { job: MediaJob }) {
  const label = STATUS_LABELS[job.status];
  if (isActiveStatus(job.status)) {
    const Icon = job.status === 'queued' ? Clock : Loader2;
    return (
      <Badge variant="secondary">
        <Icon className={job.status === 'queued' ? undefined : 'animate-spin'} aria-hidden />
        {label}
      </Badge>
    );
  }
  if (job.status === 'completed') {
    return (
      <Badge className="bg-success text-white">
        <CheckCircle2 aria-hidden />
        {label}
      </Badge>
    );
  }
  if (job.status === 'failed') {
    return (
      <Badge variant="destructive">
        <XCircle aria-hidden />
        {label}
      </Badge>
    );
  }
  return (
    <Badge variant="outline">
      <Ban aria-hidden />
      {label}
    </Badge>
  );
}

function expiryText(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `Available until ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

export interface JobListProps {
  jobs: readonly TrackedJob[];
  onCancelOrDelete: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
}

export function JobList({ jobs, onCancelOrDelete, onDismiss }: JobListProps) {
  return (
    <ul className="flex flex-col gap-3" aria-label="Downloads">
      {jobs.map(({ job, token, label, lostMessage, busy }) => {
        const active = isActiveStatus(job.status);
        const progress = Math.round(job.progress);
        const details = jobProgressText(job);
        const title = job.title ?? 'Untitled media';
        return (
          <li key={job.jobId} className="flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-xs">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="truncate text-sm font-medium" title={title}>
                  {title}
                </p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
              <span aria-live="polite" className="shrink-0">
                <StatusBadge job={job} />
              </span>
            </div>

            {active && (
              <div className="flex flex-col gap-1.5">
                <div
                  role="progressbar"
                  aria-label={`Progress for ${title}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress}
                  className="h-2 overflow-hidden rounded-full bg-muted"
                >
                  <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${progress}%` }} />
                </div>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {progress}%{details ? ` · ${details}` : job.status === 'queued' ? ' · Waiting for a free slot…' : ''}
                </p>
              </div>
            )}

            {job.status === 'failed' && job.error && (
              <p role="alert" className="text-sm text-destructive">
                {job.error.message}
              </p>
            )}
            {lostMessage && <p className="text-sm text-muted-foreground">{lostMessage}</p>}

            <div className="flex flex-wrap items-center gap-2">
              {job.status === 'completed' && !lostMessage && (
                <>
                  <Button asChild size="sm">
                    <a href={fileUrl(job.jobId, token)} download={job.fileName ?? undefined}>
                      <Download aria-hidden />
                      Save file{job.fileSize ? ` (${formatBytes(job.fileSize)})` : ''}
                    </a>
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => onCancelOrDelete(job.jobId)}>
                    <Trash2 aria-hidden />
                    Delete from server
                  </Button>
                  {expiryText(job.expiresAt) && <span className="text-xs text-muted-foreground">{expiryText(job.expiresAt)}</span>}
                </>
              )}
              {active && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onCancelOrDelete(job.jobId)}>
                  <Ban aria-hidden />
                  Cancel
                </Button>
              )}
              {!active && job.status !== 'completed' && (
                <Button size="sm" variant="ghost" onClick={() => onDismiss(job.jobId)}>
                  Dismiss
                </Button>
              )}
              {job.status === 'completed' && lostMessage && (
                <Button size="sm" variant="ghost" onClick={() => onDismiss(job.jobId)}>
                  Dismiss
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
