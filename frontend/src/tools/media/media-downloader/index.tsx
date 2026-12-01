import type { AudioTargetFormat, MediaDownloaderHealth, MediaInfo, SubtitleOutputFormat } from '@utilix/shared';
import { AlertTriangle, CloudDownload, ExternalLink, Film, Loader2, Search } from 'lucide-react';
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { cancelOrDeleteJob, createJob, fetchHealth, getJob, inspectMedia, isAbort, toFriendlyError } from './api';
import { JobList, type TrackedJob } from './JobList';
import {
  AUDIO_TARGETS,
  buildJobRequest,
  checkUrlInput,
  fileUrl,
  formatCompactCount,
  formatDuration,
  type FriendlyError,
  isActiveStatus,
  MEDIA_JOBS_STORAGE_KEY,
  parsePersistedJobs,
  pollDelayMs,
  type Selection,
  serializePersistedJobs,
  sizeLabel,
  splitOptions,
  SUBTITLE_FORMATS,
  subtitleChoices,
  thumbnailUrl,
  unavailableMessage,
} from './logic';
import { toolMeta } from './meta';

type Tab = 'video' | 'audio' | 'subtitle';

function loadPersistedJobs(): TrackedJob[] {
  try {
    return parsePersistedJobs(window.localStorage.getItem(MEDIA_JOBS_STORAGE_KEY));
  } catch {
    return [];
  }
}

function savePersistedJobs(jobs: readonly TrackedJob[]): void {
  try {
    const persistable = jobs.filter((t) => !t.lostMessage);
    if (persistable.length === 0) {
      window.localStorage.removeItem(MEDIA_JOBS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(MEDIA_JOBS_STORAGE_KEY, serializePersistedJobs(persistable));
    }
  } catch {
    // Storage may be unavailable or full (e.g. private browsing quota); keep running in memory.
  }
}

/** Triggers the browser's native download manager using the server's attachment endpoint. */
function triggerBrowserDownload(url: string, fileName?: string | null): void {
  const link = document.createElement('a');
  link.href = url;
  if (fileName) link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function ErrorBox({ error }: { error: FriendlyError }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
      <div className="flex flex-col gap-0.5">
        <p className="font-medium text-destructive">{error.message}</p>
        {error.hint && <p className="text-muted-foreground">{error.hint}</p>}
      </div>
    </div>
  );
}

interface OptionListProps {
  name: string;
  legend: string;
  options: readonly { formatId: string; label: string; fileSize: number | null; fileSizeIsEstimate: boolean; requiresMerge: boolean }[];
  value: string;
  onChange: (formatId: string) => void;
}

/** Native radio group styled as selectable rows (arrow keys work out of the box). */
function OptionList({ name, legend, options, value, onChange }: OptionListProps) {
  const idBase = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      {options.map((option, index) => {
        const labelId = `${idBase}-${index}-label`;
        const sizeId = `${idBase}-${index}-size`;
        return (
          <label
            key={option.formatId}
            className={cn(
              'flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm transition-colors',
              'has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
              value === option.formatId ? 'border-primary bg-primary/5' : 'hover:bg-accent',
            )}
          >
            <span className="flex min-w-0 items-center gap-3">
              {/* Named by the option label alone; the size is announced as a description. */}
              <input
                type="radio"
                name={name}
                value={option.formatId}
                checked={value === option.formatId}
                onChange={() => onChange(option.formatId)}
                aria-labelledby={labelId}
                aria-describedby={sizeId}
                className="size-4 accent-primary"
              />
              <span id={labelId} className="truncate">
                {option.label}
              </span>
            </span>
            <span id={sizeId} className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {sizeLabel(option)}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function MediaSummary({ media }: { media: MediaInfo }) {
  const duration = formatDuration(media.duration);
  const views = formatCompactCount(media.viewCount);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const showThumbnail = media.thumbnail !== null && !thumbnailFailed;
  return (
    <div className="flex flex-col gap-4 sm:flex-row">
      {/* The thumbnail is proxied same-origin by the server: the CSP only allows img-src 'self',
          and loading it from the platform's CDN would leak the visitor's IP. Placeholder on error. */}
      <div className="relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted sm:w-48">
        {showThumbnail ? (
          <img
            src={thumbnailUrl(media.mediaId)}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setThumbnailFailed(true)}
            className="size-full object-cover"
          />
        ) : (
          <Film className="size-8 text-muted-foreground" aria-hidden />
        )}
        {duration && (
          <span className="absolute right-1.5 bottom-1.5 rounded bg-background/90 px-1.5 py-0.5 text-xs font-medium tabular-nums">
            {duration}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 className="text-base font-semibold break-words">{media.title ?? 'Untitled media'}</h2>
        {media.uploader && <p className="text-sm text-muted-foreground">{media.uploader}</p>}
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Badge variant="secondary">{media.platformName}</Badge>
          {duration && <span>{duration}</span>}
          {views && <span>· {views} views</span>}
          {media.uploadDate && <span>· {media.uploadDate}</span>}
        </div>
        {(media.canonicalUrl ?? media.originalUrl) && (
          <a
            href={media.canonicalUrl ?? media.originalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 text-xs text-primary underline-offset-4 hover:underline"
          >
            Open on {media.platformName}
            <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </div>
    </div>
  );
}

export default function MediaDownloaderTool() {
  const urlId = useId();
  const urlErrorId = useId();
  const downloadsHeadingId = useId();

  const [health, setHealth] = useState<{ loaded: boolean; value: MediaDownloaderHealth | null }>({ loaded: false, value: null });
  const [urlInput, setUrlInput] = useState('');
  const [touched, setTouched] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<FriendlyError | null>(null);
  const [media, setMedia] = useState<MediaInfo | null>(null);

  const [tab, setTab] = useState<Tab>('video');
  const [videoFormat, setVideoFormat] = useState('');
  const [audioFormat, setAudioFormat] = useState('');
  const [audioTarget, setAudioTarget] = useState<AudioTargetFormat>('original');
  const [subtitleValue, setSubtitleValue] = useState('');
  const [subtitleFormat, setSubtitleFormat] = useState<SubtitleOutputFormat>('srt');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<FriendlyError | null>(null);

  const [jobs, setJobs] = useState<TrackedJob[]>(() => loadPersistedJobs());
  const inspectAbort = useRef<AbortController | null>(null);
  const autoDownloaded = useRef<Set<string>>(new Set());

  const urlCheck = useMemo(() => checkUrlInput(urlInput), [urlInput]);
  const options = useMemo(() => splitOptions(media?.options ?? []), [media]);
  const subtitles = useMemo(() => subtitleChoices(media?.subtitles ?? []), [media]);

  // Service availability banner (async result → setState in the promise, not the effect body).
  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then((value) => {
      if (!controller.signal.aborted) setHealth({ loaded: true, value });
    });
    return () => controller.abort();
  }, []);

  // Poll active jobs. Each update changes `jobs`, which schedules the next tick.
  useEffect(() => {
    const active = jobs.filter((t) => isActiveStatus(t.job.status) && !t.lostMessage);
    if (active.length === 0) return undefined;
    const timer = window.setTimeout(() => {
      void Promise.all(
        active.map(async (tracked) => {
          try {
            return { jobId: tracked.job.jobId, job: await getJob(tracked.job.jobId, tracked.token), lost: undefined };
          } catch (err) {
            const lost = err instanceof ApiError && err.problem.status === 404 ? 'This download is no longer available on the server.' : undefined;
            return { jobId: tracked.job.jobId, job: null, lost };
          }
        }),
      ).then((results) => {
        for (const result of results) {
          if (result.job?.status !== 'completed' || autoDownloaded.current.has(result.job.jobId)) continue;
          const tracked = active.find((t) => t.job.jobId === result.job?.jobId);
          if (!tracked) continue;
          autoDownloaded.current.add(result.job.jobId);
          triggerBrowserDownload(fileUrl(result.job.jobId, tracked.token), result.job.fileName);
        }
        setJobs((previous) =>
          previous.map((tracked) => {
            const result = results.find((r) => r.jobId === tracked.job.jobId);
            if (!result) return tracked;
            if (result.job) return { ...tracked, job: result.job };
            return result.lost ? { ...tracked, lostMessage: result.lost } : { ...tracked };
          }),
        );
      });
    }, pollDelayMs(active.map((t) => t.job.status)));
    return () => window.clearTimeout(timer);
  }, [jobs]);

  // Persist jobs in browser storage so refreshing or switching tools doesn't lose active/ready downloads.
  useEffect(() => {
    savePersistedJobs(jobs);
  }, [jobs]);

  const handleInspect = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!urlCheck.url) return;
    inspectAbort.current?.abort();
    const controller = new AbortController();
    inspectAbort.current = controller;
    setInspecting(true);
    setInspectError(null);
    setStartError(null);
    setMedia(null);
    try {
      const info = await inspectMedia(urlCheck.url, controller.signal);
      const split = splitOptions(info.options);
      const subs = subtitleChoices(info.subtitles);
      setMedia(info);
      setVideoFormat(split.video[0]?.formatId ?? '');
      setAudioFormat(split.audio[0]?.formatId ?? '');
      setAudioTarget('original');
      setSubtitleValue(subs[0]?.value ?? '');
      setTab(split.video.length > 0 ? 'video' : split.audio.length > 0 ? 'audio' : 'subtitle');
    } catch (err) {
      if (!isAbort(err)) setInspectError(toFriendlyError(err));
    } finally {
      if (inspectAbort.current === controller) {
        inspectAbort.current = null;
        setInspecting(false);
      }
    }
  };

  const currentSelection = (): { selection: Selection; label: string } | null => {
    if (tab === 'video') {
      const option = options.video.find((o) => o.formatId === videoFormat);
      return option ? { selection: { tab: 'video', formatId: option.formatId }, label: option.label } : null;
    }
    if (tab === 'audio') {
      const option = options.audio.find((o) => o.formatId === audioFormat);
      if (!option) return null;
      const target = AUDIO_TARGETS.find((t) => t.value === audioTarget);
      return {
        selection: { tab: 'audio', formatId: option.formatId, audioFormat: audioTarget },
        label: audioTarget === 'original' ? option.label : `${option.label} → ${target?.label ?? audioTarget}`,
      };
    }
    const choice = subtitles.find((s) => s.value === subtitleValue);
    return choice
      ? { selection: { tab: 'subtitle', choice, subtitleFormat }, label: `Subtitles · ${choice.label} · ${subtitleFormat.toUpperCase()}` }
      : null;
  };

  const handleStart = async () => {
    const current = currentSelection();
    if (!media || !current) return;
    setStarting(true);
    setStartError(null);
    try {
      const created = await createJob(buildJobRequest(media.mediaId, current.selection));
      const placeholder: TrackedJob = {
        token: created.accessToken,
        label: current.label,
        job: {
          jobId: created.jobId,
          kind: current.selection.tab === 'subtitle' ? 'subtitle' : current.selection.tab,
          status: created.status,
          platform: media.platform,
          title: media.title,
          formatId: current.selection.tab === 'subtitle' ? current.selection.choice.language : current.selection.formatId,
          progress: 0,
          downloadedBytes: null,
          totalBytes: null,
          speed: null,
          eta: null,
          fileName: null,
          fileSize: null,
          mimeType: null,
          error: null,
          createdAt: new Date().toISOString(),
          startedAt: null,
          completedAt: null,
          expiresAt: null,
        },
      };
      setJobs((previous) => [placeholder, ...previous]);
    } catch (err) {
      setStartError(toFriendlyError(err));
    } finally {
      setStarting(false);
    }
  };

  const handleCancelOrDelete = async (jobId: string) => {
    const tracked = jobs.find((t) => t.job.jobId === jobId);
    if (!tracked) return;
    setJobs((previous) => previous.map((t) => (t.job.jobId === jobId ? { ...t, busy: true } : t)));
    try {
      const job = await cancelOrDeleteJob(jobId, tracked.token);
      setJobs((previous) => previous.map((t) => (t.job.jobId === jobId ? { ...t, job, busy: false } : t)));
    } catch (err) {
      const message = toFriendlyError(err).message;
      setJobs((previous) => previous.map((t) => (t.job.jobId === jobId ? { ...t, busy: false, lostMessage: message } : t)));
    }
  };

  const handleDismiss = (jobId: string) => setJobs((previous) => previous.filter((t) => t.job.jobId !== jobId));

  const reset = () => {
    inspectAbort.current?.abort();
    inspectAbort.current = null;
    setUrlInput('');
    setTouched(false);
    setInspecting(false);
    setInspectError(null);
    setMedia(null);
    setTab('video');
    setVideoFormat('');
    setAudioFormat('');
    setAudioTarget('original');
    setSubtitleValue('');
    setSubtitleFormat('srt');
    setStartError(null);
  };

  const showUrlError = touched && urlCheck.error !== null;
  const serviceDown = health.loaded && health.value?.status !== 'ok';
  const canStart = media?.downloadable === true && currentSelection() !== null && !starting;

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      {serviceDown && (
        <div role="status" className="flex gap-3 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <p>
            {health.value?.status === 'disabled'
              ? 'The media downloader is disabled on this server.'
              : health.value === null
                ? 'The media downloader service can’t be reached right now.'
                : 'The media downloader is running in a degraded state; downloads may fail.'}
          </p>
        </div>
      )}

      <form onSubmit={(e) => void handleInspect(e)} className="flex flex-col gap-2" noValidate>
        <Label htmlFor={urlId}>Media link</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={urlId}
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://www.youtube.com/watch?v=…"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              setTouched(false);
            }}
            onBlur={() => setTouched(urlInput.trim() !== '')}
            aria-invalid={showUrlError || undefined}
            aria-describedby={showUrlError ? urlErrorId : undefined}
            className="sm:flex-1"
          />
          <Button type="submit" disabled={inspecting || urlInput.trim() === ''}>
            {inspecting ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />}
            {inspecting ? 'Inspecting…' : 'Inspect'}
          </Button>
        </div>
        {showUrlError && (
          <p id={urlErrorId} role="alert" className="text-sm text-destructive">
            {urlCheck.error}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Works with public media from YouTube, TikTok, X, Reddit, Vimeo, Instagram, Facebook, Twitch clips and many more.
          Only download content you own or have permission to save.
        </p>
      </form>

      {inspecting && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Looking up the media… this can take up to a minute.
        </p>
      )}
      {inspectError && <ErrorBox error={inspectError} />}

      {media && (
        <section aria-label="Media details" className="flex flex-col gap-5 rounded-lg border bg-card p-4 shadow-xs">
          <MediaSummary key={media.mediaId} media={media} />

          {!media.downloadable ? (
            <div role="status" className="flex gap-3 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              <p>{unavailableMessage(media.unavailableReason)}</p>
            </div>
          ) : (
            <>
              <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
                <TabsList>
                  <TabsTrigger value="video" disabled={options.video.length === 0}>
                    Video ({options.video.length})
                  </TabsTrigger>
                  <TabsTrigger value="audio" disabled={options.audio.length === 0}>
                    Audio ({options.audio.length})
                  </TabsTrigger>
                  <TabsTrigger value="subtitle" disabled={subtitles.length === 0}>
                    Subtitles ({subtitles.length})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="video" className="pt-3">
                  <OptionList name="video-format" legend="Quality" options={options.video} value={videoFormat} onChange={setVideoFormat} />
                </TabsContent>

                <TabsContent value="audio" className="flex flex-col gap-4 pt-3">
                  <OptionList name="audio-format" legend="Source audio" options={options.audio} value={audioFormat} onChange={setAudioFormat} />
                  <SelectOption label="Convert to" value={audioTarget} options={AUDIO_TARGETS} onValueChange={setAudioTarget} triggerClassName="w-56" />
                  {audioTarget !== 'original' && (
                    <p className="text-xs text-muted-foreground">Converting re-encodes the audio on the server and takes a little longer.</p>
                  )}
                </TabsContent>

                <TabsContent value="subtitle" className="flex flex-col gap-3 pt-3">
                  <SelectOption
                    label="Language"
                    value={subtitleValue}
                    options={subtitles}
                    onValueChange={setSubtitleValue}
                    triggerClassName="w-64"
                  />
                  <SelectOption label="Format" value={subtitleFormat} options={SUBTITLE_FORMATS} onValueChange={setSubtitleFormat} />
                </TabsContent>
              </Tabs>

              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Button onClick={() => void handleStart()} disabled={!canStart}>
                    {starting ? <Loader2 className="animate-spin" aria-hidden /> : <CloudDownload aria-hidden />}
                    {starting ? 'Starting…' : 'Download'}
                  </Button>
                  <span className="text-xs text-muted-foreground">Files stay on the server for about an hour, then are deleted.</span>
                </div>
                {startError && <ErrorBox error={startError} />}
              </div>
            </>
          )}
        </section>
      )}

      {jobs.length > 0 && (
        <section aria-labelledby={downloadsHeadingId} className="flex flex-col gap-3">
          <h2 id={downloadsHeadingId} className="text-sm font-semibold">
            Downloads
          </h2>
          <JobList jobs={jobs} onCancelOrDelete={(id) => void handleCancelOrDelete(id)} onDismiss={handleDismiss} />
          <p className="text-xs text-muted-foreground">
            Your browser download starts automatically once a file is ready. Downloads stay listed in this browser until they expire (~1 hour).
          </p>
        </section>
      )}
    </ToolPageShell>
  );
}
