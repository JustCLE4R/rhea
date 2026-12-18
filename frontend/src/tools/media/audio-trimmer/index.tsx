import { Download, Loader2, Pause, Play, ShieldCheck, Trash2, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatBytes, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  DECODE_SAMPLE_RATE,
  DEFAULT_BITRATE,
  MAX_FADE_SECONDS,
  MAX_FILE_BYTES,
  MP3_BITRATES,
  checkAudioFile,
  checkDecoded,
  clampFades,
  clampSelection,
  cutWithFades,
  encodeWav,
  estimateMp3Bytes,
  exportFileName,
  formatTime,
  moveHandle,
  parseTime,
  sampleRange,
  wavByteLength,
  wavDurationFromHeader,
  waveformPeaks,
  MAX_DURATION_SECONDS,
  type ExportFormat,
  type Mp3Bitrate,
  type Selection,
} from './logic';
import { toolMeta } from './meta';
import { MP3_NOTICE } from './mp3-notice';

const PEAK_BUCKETS = 600;

interface Loaded {
  name: string;
  size: number;
  duration: number;
  sampleRate: number;
  channelCount: number;
}

interface Exported {
  url: string;
  name: string;
  format: ExportFormat;
  size: number;
  seconds: number;
}

type Handle = 'start' | 'end';

export default function AudioTrimmerTool() {
  const ids = useId();
  /** Decoded audio stays out of React state: it can be hundreds of megabytes. */
  const channelsRef = useRef<Float32Array[]>([]);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<Handle | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number>(0);
  const exportedUrlRef = useRef<string | null>(null);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [selection, setSelection] = useState<Selection>({ start: 0, end: 0 });
  const [fadeIn, setFadeIn] = useState(0);
  const [fadeOut, setFadeOut] = useState(0);
  const [format, setFormat] = useState<ExportFormat>('wav');
  const [bitrate, setBitrate] = useState<Mp3Bitrate>(DEFAULT_BITRATE);

  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<Exported | null>(null);
  const [editing, setEditing] = useState<{ which: Handle; text: string } | null>(null);

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
      cancelAnimationFrame(rafRef.current);
      try {
        sourceRef.current?.stop();
      } catch {
        // already stopped
      }
      void audioCtxRef.current?.close();
      if (exportedUrlRef.current) URL.revokeObjectURL(exportedUrlRef.current);
    };
  }, []);

  function stopPlayback() {
    cancelAnimationFrame(rafRef.current);
    const src = sourceRef.current;
    sourceRef.current = null;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    setPlaying(false);
  }

  function clearResult() {
    if (exportedUrlRef.current) URL.revokeObjectURL(exportedUrlRef.current);
    exportedUrlRef.current = null;
    setResult(null);
    setStatus(null);
  }

  function resetAll() {
    exportAbortRef.current?.abort();
    stopPlayback();
    clearResult();
    channelsRef.current = [];
    setLoaded(null);
    setPeaks(null);
    setSelection({ start: 0, end: 0 });
    setFadeIn(0);
    setFadeOut(0);
    setFormat('wav');
    setBitrate(DEFAULT_BITRATE);
    setError(null);
    setExporting(false);
    setEditing(null);
  }

  async function handleFile(files: File[]) {
    const file = files[0];
    if (!file) return;
    exportAbortRef.current?.abort();
    stopPlayback();
    clearResult();
    setError(null);

    const problem = checkAudioFile(file.name, file.size, file.type);
    if (problem) {
      setError(problem);
      return;
    }
    setOpening(true);
    try {
      const raw = await file.arrayBuffer();
      const headerSeconds = wavDurationFromHeader(new Uint8Array(raw, 0, Math.min(raw.byteLength, 4096)));
      if (headerSeconds !== null && headerSeconds > MAX_DURATION_SECONDS) {
        setError(`This audio is ${formatTime(headerSeconds)} long. The limit is ${MAX_DURATION_SECONDS / 60} minutes.`);
        return;
      }
      let buffer: AudioBuffer;
      try {
        buffer = await new OfflineAudioContext(2, 1, DECODE_SAMPLE_RATE).decodeAudioData(raw);
      } catch {
        setError(
          `This browser could not decode ${file.name}. The file may be damaged, or its format (some M4A and OGG variants) is not supported here. Try MP3 or WAV.`,
        );
        return;
      }
      const tooBig = checkDecoded(buffer.duration, buffer.numberOfChannels, buffer.sampleRate);
      if (tooBig) {
        setError(tooBig);
        return;
      }
      const channels: Float32Array[] = [];
      for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) channels.push(buffer.getChannelData(c));
      channelsRef.current = channels;
      setPeaks(waveformPeaks(channels, PEAK_BUCKETS));
      setLoaded({
        name: file.name,
        size: file.size,
        duration: buffer.duration,
        sampleRate: buffer.sampleRate,
        channelCount: buffer.numberOfChannels,
      });
      setSelection({ start: 0, end: buffer.duration });
      setFadeIn(0);
      setFadeOut(0);
      setPlayhead(0);
    } catch {
      setError(`${file.name} could not be read.`);
    } finally {
      setOpening(false);
    }
  }

  // ── Selection controls ─────────────────────────────────────────────────────
  function changeSelection(next: Selection) {
    if (!loaded) return;
    stopPlayback();
    clearResult();
    setSelection(clampSelection(next, loaded.duration));
  }

  function setHandle(which: Handle, seconds: number) {
    if (!loaded) return;
    changeSelection(moveHandle(selection, which, seconds, loaded.duration));
  }

  function secondsAt(clientX: number): number {
    const el = trackRef.current;
    if (!el || !loaded) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(loaded.duration, Math.max(0, ((clientX - rect.left) / rect.width) * loaded.duration));
  }

  function onHandleDown(which: Handle, e: PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = which;
  }

  function onHandleMove(e: PointerEvent<HTMLDivElement>) {
    const which = dragRef.current;
    if (which) setHandle(which, secondsAt(e.clientX));
  }

  function onHandleUp(e: PointerEvent<HTMLDivElement>) {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }

  function onHandleKey(which: Handle, e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 1 : 0.1;
    const current = which === 'start' ? selection.start : selection.end;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      setHandle(which, current - step);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      setHandle(which, current + step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHandle(which, 0);
    } else if (e.key === 'End' && loaded) {
      e.preventDefault();
      setHandle(which, loaded.duration);
    }
  }

  function onTrackDown(e: PointerEvent<HTMLDivElement>) {
    if (!loaded || e.target !== e.currentTarget) return;
    const t = secondsAt(e.clientX);
    const nearest: Handle = Math.abs(t - selection.start) <= Math.abs(t - selection.end) ? 'start' : 'end';
    setHandle(nearest, t);
  }

  function commitTime(which: Handle) {
    if (!editing || editing.which !== which) return;
    const parsed = parseTime(editing.text);
    setEditing(null);
    if (parsed !== null) setHandle(which, parsed);
  }

  // ── Derived numbers ────────────────────────────────────────────────────────
  const selSeconds = Math.max(0, selection.end - selection.start);
  const fades = useMemo(() => clampFades(fadeIn, fadeOut, selSeconds), [fadeIn, fadeOut, selSeconds]);
  const outChannels = loaded ? Math.min(2, loaded.channelCount) : 2;
  const wavSize = loaded ? wavByteLength(Math.round(selSeconds * loaded.sampleRate), outChannels) : 0;
  const mp3Size = estimateMp3Bytes(selSeconds, bitrate);

  function buildCut(): Float32Array[] | null {
    if (!loaded) return null;
    const total = channelsRef.current[0]?.length ?? 0;
    const { from, to } = sampleRange(selection, loaded.sampleRate, total);
    if (to <= from) return null;
    return cutWithFades(channelsRef.current, from, to, loaded.sampleRate, fades.fadeIn, fades.fadeOut);
  }

  // ── Playback ───────────────────────────────────────────────────────────────
  function handlePlay() {
    if (!loaded) return;
    if (playing) {
      stopPlayback();
      return;
    }
    const cut = buildCut();
    if (!cut) return;
    const Ctor = window.AudioContext;
    audioCtxRef.current ??= new Ctor();
    const ctx = audioCtxRef.current;
    void ctx.resume();
    const buffer = ctx.createBuffer(cut.length, cut[0]?.length ?? 1, loaded.sampleRate);
    cut.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const began = ctx.currentTime;
    const startAt = selection.start;
    source.onended = () => {
      if (sourceRef.current === source) {
        sourceRef.current = null;
        cancelAnimationFrame(rafRef.current);
        setPlaying(false);
        setPlayhead(selection.start);
      }
    };
    sourceRef.current = source;
    source.start();
    setPlaying(true);
    const tick = () => {
      setPlayhead(Math.min(selection.end, startAt + (ctx.currentTime - began)));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  // ── Export ─────────────────────────────────────────────────────────────────
  async function handleExport() {
    if (!loaded) return;
    stopPlayback();
    clearResult();
    setError(null);
    const cut = buildCut();
    if (!cut) {
      setError('Select a part of the audio to export.');
      return;
    }
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExporting(true);
    setProgress(0);

    let bytes: Uint8Array<ArrayBuffer>;
    if (format === 'wav') {
      bytes = encodeWav(cut, loaded.sampleRate);
    } else {
      const { encodeMp3 } = await import('./mp3');
      const out = await encodeMp3({
        channels: cut,
        sampleRate: loaded.sampleRate,
        kbps: bitrate,
        signal: controller.signal,
        onProgress: setProgress,
      });
      if (exportAbortRef.current !== controller) return;
      if (!out.ok) {
        setExporting(false);
        if (out.cancelled) setStatus('Cancelled. Nothing was saved.');
        else setError(out.error ?? 'The export failed.');
        return;
      }
      bytes = out.bytes;
    }
    if (exportAbortRef.current !== controller) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: format === 'wav' ? 'audio/wav' : 'audio/mpeg' }));
    exportedUrlRef.current = url;
    setResult({ url, name: exportFileName(loaded.name, format), format, size: bytes.byteLength, seconds: selSeconds });
    setExporting(false);
  }

  const pct = (s: number) => (loaded && loaded.duration > 0 ? `${(s / loaded.duration) * 100}%` : '0%');

  const waveformPath = useMemo(() => {
    if (!peaks) return '';
    let d = '';
    for (let i = 0; i < peaks.length; i++) {
      const h = Math.max(1, (peaks[i] ?? 0) * 46);
      d += `M${i + 0.5} ${50 - h}V${50 + h}`;
    }
    return d;
  }, [peaks]);

  const handleBase =
    'absolute top-0 z-10 flex h-full w-4 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center rounded-sm bg-primary text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60';

  return (
    <ToolPageShell meta={toolMeta} onReset={resetAll}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Decoded and encoded on your device. The file is never uploaded. Files up to{' '}
            {formatBytes(MAX_FILE_BYTES)} and {MAX_DURATION_SECONDS / 60} minutes.
          </span>
        </div>

        {!loaded ? (
          <FileDropzone
            accept="audio/*,.mp3,.wav,.ogg,.oga,.m4a"
            maxSizeBytes={MAX_FILE_BYTES}
            disabled={opening}
            onFilesSelected={(f) => void handleFile(f)}
            onFilesRejected={(r) => setError(r.map((x) => x.message).join(' · '))}
            label="Drop an audio file here or click to browse"
            hint="MP3, WAV, OGG or M4A"
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="truncate text-sm font-semibold">{loaded.name}</p>
              <Badge variant="secondary">
                {formatTime(loaded.duration)} · {formatBytes(loaded.size)} ·{' '}
                {loaded.channelCount === 1 ? 'mono' : 'stereo'} · {formatNumber(Math.round(loaded.sampleRate))} Hz
              </Badge>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={exporting} onClick={resetAll}>
              <Trash2 aria-hidden />
              Remove audio
            </Button>
          </div>
        )}

        {opening && (
          <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Decoding the audio…</span>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {loaded && peaks && (
          <>
            <section aria-label="Waveform" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <div
                ref={trackRef}
                onPointerDown={onTrackDown}
                className="relative h-32 select-none overflow-visible rounded-md bg-muted/40"
              >
                <svg
                  viewBox={`0 0 ${PEAK_BUCKETS} 100`}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full text-primary"
                  role="img"
                  aria-label={`Waveform of ${loaded.name}`}
                >
                  <path d={waveformPath} stroke="currentColor" strokeWidth="1" fill="none" vectorEffect="non-scaling-stroke" opacity="0.75" />
                </svg>
                <div className="pointer-events-none absolute inset-y-0 left-0 bg-background/70" style={{ width: pct(selection.start) }} />
                <div className="pointer-events-none absolute inset-y-0 right-0 bg-background/70" style={{ width: `calc(100% - ${pct(selection.end)})` }} />
                {playing && (
                  <div className="pointer-events-none absolute inset-y-0 z-10 w-px bg-foreground" style={{ left: pct(playhead) }} />
                )}
                {(['start', 'end'] as const).map((which) => {
                  const value = which === 'start' ? selection.start : selection.end;
                  return (
                    <div
                      key={which}
                      role="slider"
                      tabIndex={0}
                      aria-label={which === 'start' ? 'Start of selection' : 'End of selection'}
                      aria-orientation="horizontal"
                      aria-valuemin={0}
                      aria-valuemax={loaded.duration}
                      aria-valuenow={Number(value.toFixed(3))}
                      aria-valuetext={formatTime(value)}
                      className={handleBase}
                      style={{ left: pct(value) }}
                      onPointerDown={(e) => onHandleDown(which, e)}
                      onPointerMove={onHandleMove}
                      onPointerUp={onHandleUp}
                      onPointerCancel={onHandleUp}
                      onKeyDown={(e) => onHandleKey(which, e)}
                    >
                      <span className="h-5 w-0.5 rounded bg-primary-foreground/80" aria-hidden />
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                Drag the handles, or focus one and use the arrow keys (Shift for 1 s). Selected: {formatTime(selSeconds)}.
              </p>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(['start', 'end'] as const).map((which) => {
                  const value = which === 'start' ? selection.start : selection.end;
                  const draft = editing?.which === which ? editing.text : formatTime(value);
                  const bad = editing?.which === which && parseTime(editing.text) === null;
                  return (
                    <div key={which} className="flex flex-col gap-1.5">
                      <Label htmlFor={`${ids}-${which}`}>{which === 'start' ? 'Start' : 'End'}</Label>
                      <Input
                        id={`${ids}-${which}`}
                        value={draft}
                        inputMode="decimal"
                        autoComplete="off"
                        aria-invalid={bad}
                        className="font-mono"
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setEditing({ which, text: e.target.value })}
                        onBlur={() => commitTime(which)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitTime(which);
                          if (e.key === 'Escape') setEditing(null);
                        }}
                      />
                    </div>
                  );
                })}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-fin`}>Fade in (seconds)</Label>
                  <Input
                    id={`${ids}-fin`}
                    type="number"
                    min={0}
                    max={MAX_FADE_SECONDS}
                    step={0.1}
                    value={fadeIn}
                    onChange={(e) => {
                      stopPlayback();
                      clearResult();
                      setFadeIn(Number(e.target.value));
                    }}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-fout`}>Fade out (seconds)</Label>
                  <Input
                    id={`${ids}-fout`}
                    type="number"
                    min={0}
                    max={MAX_FADE_SECONDS}
                    step={0.1}
                    value={fadeOut}
                    onChange={(e) => {
                      stopPlayback();
                      clearResult();
                      setFadeOut(Number(e.target.value));
                    }}
                  />
                </div>
              </div>
              {(fades.fadeIn !== fadeIn || fades.fadeOut !== fadeOut) && (
                <p className="text-xs text-muted-foreground">
                  The fades are shortened to fit the selection ({fades.fadeIn.toFixed(1)} s in, {fades.fadeOut.toFixed(1)} s out).
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" onClick={handlePlay} disabled={exporting}>
                  {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                  {playing ? 'Stop' : 'Play selection'}
                </Button>
                {playing && <span className="font-mono text-xs text-muted-foreground">{formatTime(playhead)}</span>}
              </div>
            </section>

            <section aria-label="Export" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <Tabs
                  value={format}
                  onValueChange={(v) => {
                    setFormat(v === 'mp3' ? 'mp3' : 'wav');
                    clearResult();
                  }}
                >
                  <TabsList aria-label="Export format">
                    <TabsTrigger value="wav" disabled={exporting}>
                      WAV
                    </TabsTrigger>
                    <TabsTrigger value="mp3" disabled={exporting}>
                      MP3
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                {format === 'mp3' && (
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`${ids}-br`}>Bitrate</Label>
                    <Select
                      value={String(bitrate)}
                      onValueChange={(v) => {
                        const n = MP3_BITRATES.find((b) => String(b) === v);
                        if (n) {
                          setBitrate(n);
                          clearResult();
                        }
                      }}
                    >
                      <SelectTrigger id={`${ids}-br`} className="w-32" disabled={exporting}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MP3_BITRATES.map((b) => (
                          <SelectItem key={b} value={String(b)}>
                            {b} kbps
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <span className="text-xs text-muted-foreground">
                  {format === 'wav'
                    ? `16-bit WAV, about ${formatBytes(wavSize)}`
                    : `about ${formatBytes(mp3Size)}${loaded.channelCount > 2 ? ' (first two channels)' : ''}`}
                </span>
                <div className="ms-auto">
                  {exporting ? (
                    <Button type="button" variant="outline" onClick={() => exportAbortRef.current?.abort()}>
                      <X aria-hidden />
                      Cancel
                    </Button>
                  ) : (
                    <Button type="button" onClick={() => void handleExport()}>
                      <Download aria-hidden />
                      Export {format.toUpperCase()}
                    </Button>
                  )}
                </div>
              </div>

              {exporting && (
                <div role="status" className="flex flex-col gap-2 rounded-md border bg-muted/40 px-3 py-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
                    <span>Encoding… {Math.round(progress * 100)}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Encoding progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress * 100)}
                    className="h-1.5 overflow-hidden rounded-full bg-muted"
                  >
                    <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                </div>
              )}

              {status && !exporting && (
                <p role="status" className="text-sm text-muted-foreground">
                  {status}
                </p>
              )}

              {result && (
                <div className={cn('flex flex-col gap-3 border-t pt-3')}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm font-semibold">
                      {result.name} · {formatBytes(result.size)} · {formatTime(result.seconds)}
                    </p>
                    <a
                      href={result.url}
                      download={result.name}
                      className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      <Download className="size-4" aria-hidden />
                      Download {result.name}
                    </a>
                  </div>
                  <audio controls src={result.url} className="w-full" aria-label="Preview of the exported file" />
                </div>
              )}
              {format === 'mp3' && <p className="text-xs text-muted-foreground">{MP3_NOTICE}</p>}
            </section>
          </>
        )}
      </div>
    </ToolPageShell>
  );
}
