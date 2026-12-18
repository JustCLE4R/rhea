/**
 * Pure audio maths for the Audio Trimmer: input caps, time parsing and formatting, selection
 * ranges, fades, waveform peaks and the WAV container. Samples are Float32 in [-1, 1], one array
 * per channel. No Web Audio, no DOM.
 */

/** A decoded file lives in memory as 32-bit floats: about 21 MB per minute of 44.1 kHz stereo. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_DURATION_SECONDS = 20 * 60;
export const MAX_DECODED_BYTES = 450 * 1024 * 1024;
export const MIN_SELECTION_SECONDS = 0.05;
export const MAX_FADE_SECONDS = 30;
/** Every file is decoded at this rate (the browser resamples), which MP3 encoders accept. */
export const DECODE_SAMPLE_RATE = 44100;

export const MP3_BITRATES = [96, 128, 160, 192, 256, 320] as const;
export type Mp3Bitrate = (typeof MP3_BITRATES)[number];
export const DEFAULT_BITRATE: Mp3Bitrate = 192;

export type ExportFormat = 'wav' | 'mp3';

const SUPPORTED_EXTENSIONS = ['mp3', 'wav', 'wave', 'ogg', 'oga', 'm4a'] as const;

export function decodedBytes(durationSeconds: number, channels: number, sampleRate: number): number {
  return Math.ceil(durationSeconds * sampleRate) * channels * 4;
}

/** A plain message when a file cannot be opened, or null when it may be decoded. */
export function checkAudioFile(name: string, size: number, mimeType = ''): string | null {
  if (size <= 0) return `${name} is empty (0 bytes).`;
  if (size > MAX_FILE_BYTES) {
    return `${name} is larger than 20 MiB. Decoded audio takes about 20 MB of memory per minute, so longer files can crash the tab.`;
  }
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  const typeOk = /^audio\/(mpeg|mp3|wav|x-wav|wave|ogg|mp4|x-m4a|m4a|aac)/.test(mimeType.toLowerCase());
  const extOk = (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
  if (!extOk && !typeOk) {
    return `${name} is not an MP3, WAV, OGG or M4A file.`;
  }
  return null;
}

/** Checks the decoded length; the decode is released by the caller when this returns a message. */
export function checkDecoded(
  durationSeconds: number,
  channels: number,
  sampleRate: number,
): string | null {
  if (!(durationSeconds > 0) || channels < 1) return 'This file has no audio in it.';
  if (
    durationSeconds > MAX_DURATION_SECONDS ||
    decodedBytes(durationSeconds, channels, sampleRate) > MAX_DECODED_BYTES
  ) {
    return `This audio is ${formatTime(durationSeconds)} long. The limit is ${MAX_DURATION_SECONDS / 60} minutes (it would need hundreds of megabytes of memory).`;
  }
  return null;
}

/** WAV header check before decoding: refuses a PCM WAV that is clearly over the duration cap. */
export function wavDurationFromHeader(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let pos = 12;
  let byteRate = 0;
  while (pos + 8 <= bytes.byteLength) {
    const id = tag(pos);
    const size = view.getUint32(pos + 4, true);
    if (id === 'fmt ' && pos + 20 <= bytes.byteLength) {
      byteRate = view.getUint32(pos + 16, true);
    } else if (id === 'data') {
      const dataBytes = Math.min(size, bytes.byteLength - pos - 8);
      return byteRate > 0 ? dataBytes / byteRate : null;
    }
    pos += 8 + size + (size % 2);
  }
  return null;
}

// ── Time ─────────────────────────────────────────────────────────────────────

/** `83.5` → `1:23.500`; hours appear only when needed. */
export function formatTime(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  const frac = String(ms % 1000).padStart(3, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${ss}.${frac}`
    : `${m}:${ss}.${frac}`;
}

/** Reads `83.5`, `1:23.5` or `1:02:03.25` as seconds; null when it isn't a time. */
export function parseTime(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d*)?$/.test(t) && !/^\d*\.\d+$/.test(t)) return null;
  const parts = t.split(':');
  if (parts.length > 3) return null;
  let total = 0;
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isFinite(n)) return null;
    total = total * 60 + n;
  }
  if (parts.length > 1 && parts.slice(1).some((p) => Number(p) >= 60)) return null;
  return total;
}

// ── Selection ────────────────────────────────────────────────────────────────

export interface Selection {
  start: number;
  end: number;
}

/** Keeps start and end inside the file, in order, and at least `MIN_SELECTION_SECONDS` apart. */
export function clampSelection(sel: Selection, duration: number): Selection {
  const d = Math.max(0, Number.isFinite(duration) ? duration : 0);
  const min = Math.min(MIN_SELECTION_SECONDS, d);
  let start = Number.isFinite(sel.start) ? sel.start : 0;
  let end = Number.isFinite(sel.end) ? sel.end : d;
  start = Math.min(Math.max(0, start), d);
  end = Math.min(Math.max(0, end), d);
  if (end - start < min) {
    if (start + min <= d) end = start + min;
    else {
      end = d;
      start = Math.max(0, d - min);
    }
  }
  return { start, end };
}

export function moveHandle(
  sel: Selection,
  which: 'start' | 'end',
  seconds: number,
  duration: number,
): Selection {
  if (which === 'start') {
    const start = Math.min(Math.max(0, seconds), Math.max(0, sel.end - MIN_SELECTION_SECONDS));
    return clampSelection({ start, end: sel.end }, duration);
  }
  const end = Math.max(Math.min(duration, seconds), Math.min(duration, sel.start + MIN_SELECTION_SECONDS));
  return clampSelection({ start: sel.start, end }, duration);
}

/** First and one-past-last sample index of a selection. */
export function sampleRange(
  sel: Selection,
  sampleRate: number,
  totalSamples: number,
): { from: number; to: number } {
  const from = Math.min(totalSamples, Math.max(0, Math.round(sel.start * sampleRate)));
  const to = Math.min(totalSamples, Math.max(from, Math.round(sel.end * sampleRate)));
  return { from, to };
}

// ── Fades ────────────────────────────────────────────────────────────────────

/** Fade lengths in seconds, limited so they never overlap or exceed the selection. */
export function clampFades(
  fadeIn: number,
  fadeOut: number,
  selectionSeconds: number,
): { fadeIn: number; fadeOut: number } {
  const clean = (v: number) => (Number.isFinite(v) ? Math.min(MAX_FADE_SECONDS, Math.max(0, v)) : 0);
  let a = clean(fadeIn);
  let b = clean(fadeOut);
  const room = Math.max(0, selectionSeconds);
  if (a + b > room) {
    const scale = room / (a + b);
    a *= scale;
    b *= scale;
  }
  return { fadeIn: a, fadeOut: b };
}

/** Linear gain at sample `i` of `n` for fades of `inSamples` and `outSamples`. */
export function fadeGain(i: number, n: number, inSamples: number, outSamples: number): number {
  let g = 1;
  if (inSamples > 0 && i < inSamples) g = Math.min(g, i / inSamples);
  const fromEnd = n - 1 - i;
  if (outSamples > 0 && fromEnd < outSamples) g = Math.min(g, fromEnd / outSamples);
  return Math.max(0, Math.min(1, g));
}

/** A copy of `channels[from, to)` with the fades applied. The input is not modified. */
export function cutWithFades(
  channels: readonly Float32Array[],
  from: number,
  to: number,
  sampleRate: number,
  fadeInSeconds: number,
  fadeOutSeconds: number,
): Float32Array[] {
  const n = Math.max(0, to - from);
  const fades = clampFades(fadeInSeconds, fadeOutSeconds, n / sampleRate);
  const inS = Math.round(fades.fadeIn * sampleRate);
  const outS = Math.round(fades.fadeOut * sampleRate);
  return channels.map((ch) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      out[i] = (ch[from + i] ?? 0) * fadeGain(i, n, inS, outS);
    }
    return out;
  });
}

// ── Waveform ─────────────────────────────────────────────────────────────────

/** Largest absolute sample per bucket across all channels, 0–1. */
export function waveformPeaks(channels: readonly Float32Array[], buckets: number): Float32Array {
  const count = Math.max(1, Math.floor(buckets));
  const peaks = new Float32Array(count);
  const total = channels.reduce((m, c) => Math.max(m, c.length), 0);
  if (total === 0) return peaks;
  const per = total / count;
  for (const ch of channels) {
    for (let b = 0; b < count; b++) {
      const from = Math.floor(b * per);
      const to = Math.min(ch.length, Math.max(from + 1, Math.floor((b + 1) * per)));
      let max = peaks[b] ?? 0;
      for (let i = from; i < to; i++) {
        const v = Math.abs(ch[i] ?? 0);
        if (v > max) max = v;
      }
      peaks[b] = Math.min(1, max);
    }
  }
  return peaks;
}

// ── WAV ──────────────────────────────────────────────────────────────────────

export function floatToInt16(x: number): number {
  const v = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
  return v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
}

export function wavByteLength(samplesPerChannel: number, channels: number): number {
  return 44 + samplesPerChannel * channels * 2;
}

/** 16-bit PCM WAV, channels interleaved. */
export function encodeWav(
  channels: readonly Float32Array[],
  sampleRate: number,
): Uint8Array<ArrayBuffer> {
  const nCh = channels.length;
  const n = nCh === 0 ? 0 : (channels[0]?.length ?? 0);
  const dataBytes = n * nCh * 2;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const ascii = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, nCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * nCh * 2, true);
  view.setUint16(32, nCh * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  let pos = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nCh; c++) {
      view.setInt16(pos, floatToInt16(channels[c]?.[i] ?? 0), true);
      pos += 2;
    }
  }
  return out;
}

export function estimateMp3Bytes(seconds: number, kbps: number): number {
  return Math.round((Math.max(0, seconds) * kbps * 1000) / 8);
}

export function exportFileName(original: string, format: ExportFormat): string {
  const base = original
    .replace(/\.[^./\\]+$/, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 120);
  return `${base || 'audio'}-trimmed.${format}`;
}
