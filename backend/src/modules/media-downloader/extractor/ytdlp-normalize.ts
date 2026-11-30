import type { MediaDownloadOption, MediaErrorCode, MediaFormat, SubtitleTrack } from '@utilix/shared';
import { MediaError } from '../errors';
import { isGenericExtractor, platformFromExtractor } from '../platforms';
import type { InspectedMedia } from './types';
import { mergeContainerFor } from './ytdlp-args';

/**
 * Normalizes `yt-dlp --dump-single-json` output into the platform-independent `MediaInfo`
 * shape. Every field is read defensively: missing or oddly-typed values become `null`, never
 * an exception. Only structural problems (playlist, generic extractor, not JSON) throw.
 */

type Raw = Record<string, unknown>;

const asRecord = (v: unknown): Raw | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : null);
const asString = (v: unknown, max = 2048): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null);
const asNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const asInt = (v: unknown): number | null => {
  const n = asNumber(v);
  return n === null ? null : Math.round(n);
};
const asHttpUrl = (v: unknown): string | null => {
  const s = asString(v);
  if (!s) return null;
  try {
    const url = new URL(s);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
};

/** Protocols yt-dlp's native downloader handles (and that therefore honour --proxy). */
const NATIVE_PROTOCOLS = new Set(['http', 'https', 'm3u8', 'm3u8_native', 'http_dash_segments', 'http_dash_segments_generator']);
const AUDIO_EXTENSIONS = new Set(['m4a', 'mp3', 'aac', 'opus', 'ogg', 'oga', 'wav', 'flac', 'weba']);

export interface NormalizeOptions {
  ffmpegAvailable: boolean;
  maxDurationSeconds: number;
}

function codec(v: unknown): string | null | 'none' {
  const s = asString(v, 64);
  if (s === null) return null;
  return s.toLowerCase() === 'none' ? 'none' : s;
}

function formatType(raw: Raw, ext: string): MediaFormat['type'] | null {
  const v = codec(raw.vcodec);
  const a = codec(raw.acodec);
  if (v === 'none' && a === 'none') return null; // storyboards / images
  if (v === 'none') return 'audio';
  if (a === 'none') return 'video-only';
  if (v === null && a === null) return AUDIO_EXTENSIONS.has(ext) ? 'audio' : 'video';
  if (v === null && a !== null) return AUDIO_EXTENSIONS.has(ext) || raw.video_ext === 'none' ? 'audio' : 'video';
  return 'video';
}

function normalizeFormat(rawValue: unknown): MediaFormat | null {
  const raw = asRecord(rawValue);
  if (!raw) return null;
  const formatId = asString(raw.format_id, 64);
  const extension = asString(raw.ext, 16)?.toLowerCase() ?? null;
  if (!formatId || !/^[A-Za-z0-9_.-]{1,64}$/.test(formatId) || !extension || extension === 'mhtml') return null;
  const type = formatType(raw, extension);
  if (!type) return null;

  const protocol = asString(raw.protocol, 64);
  const exactSize = asInt(raw.filesize);
  const approxSize = asInt(raw.filesize_approx);
  const width = asInt(raw.width);
  const height = asInt(raw.height);
  const v = codec(raw.vcodec);
  const a = codec(raw.acodec);
  const protocolOk = protocol === null || protocol.split('+').every((p) => NATIVE_PROTOCOLS.has(p));

  return {
    formatId,
    type,
    extension,
    protocol,
    width,
    height,
    resolution: type === 'audio' ? null : height ? `${height}p` : asString(raw.resolution, 32),
    fps: asNumber(raw.fps),
    videoCodec: v === 'none' ? null : v,
    audioCodec: a === 'none' ? null : a,
    bitrateKbps: asNumber(raw.tbr) ?? asNumber(raw.abr) ?? asNumber(raw.vbr),
    audioChannels: asInt(raw.audio_channels),
    sampleRate: asInt(raw.asr),
    language: asString(raw.language, 32),
    dynamicRange: asString(raw.dynamic_range, 16),
    note: asString(raw.format_note, 128),
    fileSize: exactSize ?? approxSize,
    fileSizeIsEstimate: exactSize === null && approxSize !== null,
    downloadable: raw.has_drm !== true && protocolOk,
  };
}

function codecLabel(c: string | null): string | null {
  if (!c) return null;
  const k = c.toLowerCase();
  if (k.startsWith('avc') || k.startsWith('h264')) return 'H.264';
  if (k.startsWith('hev') || k.startsWith('hvc') || k.startsWith('h265')) return 'H.265';
  if (k.startsWith('vp09') || k.startsWith('vp9')) return 'VP9';
  if (k.startsWith('vp8')) return 'VP8';
  if (k.startsWith('av01')) return 'AV1';
  if (k.startsWith('mp4a') || k === 'aac') return 'AAC';
  if (k.startsWith('opus')) return 'Opus';
  if (k.startsWith('vorbis')) return 'Vorbis';
  if (k.startsWith('mp3')) return 'MP3';
  if (k.startsWith('flac')) return 'FLAC';
  return c.split('.')[0] ?? c;
}

const sizeSum = (parts: MediaFormat[]) => {
  if (parts.some((p) => p.fileSize === null)) return { fileSize: null, fileSizeIsEstimate: false };
  return {
    fileSize: parts.reduce((sum, p) => sum + (p.fileSize ?? 0), 0),
    fileSizeIsEstimate: parts.some((p) => p.fileSizeIsEstimate),
  };
};

const rank = (f: MediaFormat) => (f.bitrateKbps ?? 0) + (f.fps ?? 0) / 1000;
const isAvc = (f: MediaFormat) => (f.videoCodec ?? '').toLowerCase().startsWith('avc');
const isAac = (f: MediaFormat) => (f.audioCodec ?? '').toLowerCase().startsWith('mp4a');

function bestAudioFor(video: MediaFormat, audios: MediaFormat[]): MediaFormat | null {
  const compatible =
    video.extension === 'mp4'
      ? audios.filter((a) => a.extension === 'm4a' || isAac(a))
      : video.extension === 'webm'
        ? audios.filter((a) => a.extension === 'webm' || (a.audioCodec ?? '').toLowerCase().startsWith('opus'))
        : [];
  const pool = compatible.length > 0 ? compatible : audios;
  return [...pool].sort((x, y) => rank(y) - rank(x))[0] ?? null;
}

/** Curated, ready-to-use selections: best per resolution (+ an MP4/H.264 variant) and best audio per type. */
export function buildDownloadOptions(formats: MediaFormat[], ffmpegAvailable: boolean): MediaDownloadOption[] {
  const usable = formats.filter((f) => f.downloadable);
  const audios = usable.filter((f) => f.type === 'audio');
  const videos = usable.filter((f) => f.type === 'video' || (f.type === 'video-only' && ffmpegAvailable && audios.length > 0));
  const options: MediaDownloadOption[] = [];
  const seen = new Set<string>();

  const add = (video: MediaFormat) => {
    const audio = video.type === 'video-only' ? bestAudioFor(video, audios) : null;
    if (video.type === 'video-only' && !audio) return;
    const parts = audio ? [video, audio] : [video];
    const formatId = parts.map((p) => p.formatId).join('+');
    if (seen.has(formatId)) return;
    seen.add(formatId);
    const extension = audio ? mergeContainerFor(video.extension, audio.extension) : video.extension;
    const fpsLabel = video.fps && video.fps > 30 ? String(Math.round(video.fps)) : '';
    const codecs = [codecLabel(video.videoCodec), codecLabel(audio?.audioCodec ?? video.audioCodec)].filter(Boolean).join(' + ');
    options.push({
      formatId,
      kind: 'video',
      label: [`${video.height ? `${video.height}p${fpsLabel}` : (video.resolution ?? 'Video')}`, extension.toUpperCase(), codecs]
        .filter(Boolean)
        .join(' · '),
      extension,
      height: video.height,
      fps: video.fps,
      videoCodec: video.videoCodec,
      audioCodec: audio?.audioCodec ?? video.audioCodec,
      requiresMerge: audio !== null,
      ...sizeSum(parts),
    });
  };

  const heights = [...new Set(videos.map((v) => v.height ?? 0))].sort((a, b) => b - a);
  for (const height of heights) {
    const atHeight = videos.filter((v) => (v.height ?? 0) === height).sort((x, y) => rank(y) - rank(x));
    const best = atHeight[0];
    if (best) add(best);
    const avc = atHeight.find((v) => isAvc(v) && v.extension === 'mp4');
    if (avc && avc !== best) add(avc);
  }

  const audioByExt = new Map<string, MediaFormat>();
  for (const audio of [...audios].sort((x, y) => rank(y) - rank(x))) {
    if (!audioByExt.has(audio.extension)) audioByExt.set(audio.extension, audio);
  }
  for (const audio of audioByExt.values()) {
    options.push({
      formatId: audio.formatId,
      kind: 'audio',
      label: ['Audio', audio.extension.toUpperCase(), codecLabel(audio.audioCodec), audio.bitrateKbps ? `${Math.round(audio.bitrateKbps)} kbps` : null]
        .filter(Boolean)
        .join(' · '),
      extension: audio.extension,
      height: null,
      fps: null,
      videoCodec: null,
      audioCodec: audio.audioCodec,
      requiresMerge: false,
      fileSize: audio.fileSize,
      fileSizeIsEstimate: audio.fileSizeIsEstimate,
    });
  }
  return options;
}

function normalizeSubtitles(manual: unknown, automatic: unknown, originalLanguage: string | null): SubtitleTrack[] {
  const tracks: SubtitleTrack[] = [];
  const collect = (source: unknown, isAuto: boolean) => {
    const map = asRecord(source);
    if (!map) return [];
    const out: SubtitleTrack[] = [];
    for (const [language, entries] of Object.entries(map)) {
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(language) || language === 'live_chat' || !Array.isArray(entries)) continue;
      const formats = [...new Set(entries.map((e) => asString(asRecord(e)?.ext, 8)).filter((e): e is string => e !== null))];
      if (formats.length === 0) continue;
      out.push({ language, name: asString(asRecord(entries[0])?.name, 128), automatic: isAuto, formats });
    }
    return out;
  };
  tracks.push(...collect(manual, false));
  // Auto-captions can list ~150 machine translations; keep originals first and cap the list.
  const auto = collect(automatic, true).sort((a, b) => {
    const score = (t: SubtitleTrack) => (t.language.endsWith('-orig') || t.language === originalLanguage ? 0 : 1);
    return score(a) - score(b);
  });
  tracks.push(...auto.slice(0, 30));
  return tracks;
}

const AUTH_AVAILABILITY: Readonly<Record<string, MediaErrorCode>> = {
  private: 'MEDIA_PRIVATE',
  premium_only: 'AUTHENTICATION_REQUIRED',
  subscriber_only: 'AUTHENTICATION_REQUIRED',
  needs_auth: 'AUTHENTICATION_REQUIRED',
};

export function normalizeYtDlpInfo(json: unknown, originalUrl: string, options: NormalizeOptions): InspectedMedia {
  const info = asRecord(json);
  if (!info) throw new MediaError('EXTRACTION_FAILED');
  if (info._type === 'playlist' || info._type === 'multi_video' || Array.isArray(info.entries)) {
    throw new MediaError('PLAYLIST_NOT_SUPPORTED');
  }
  const extractorKey = asString(info.extractor_key, 64) ?? asString(info.extractor, 64) ?? 'unknown';
  if (isGenericExtractor(extractorKey)) throw new MediaError('UNSUPPORTED_PLATFORM');
  const platform = platformFromExtractor(extractorKey);

  const rawFormats = Array.isArray(info.formats) ? info.formats : [info];
  const formats = rawFormats.map(normalizeFormat).filter((f): f is MediaFormat => f !== null);
  const formatOptions = buildDownloadOptions(formats, options.ffmpegAvailable);

  const duration = asNumber(info.duration);
  const availability = asString(info.availability, 32);
  const liveStatus = asString(info.live_status, 32);
  const ageLimit = asInt(info.age_limit);
  const requiresAuthentication = availability !== null && availability in AUTH_AVAILABILITY;

  let unavailableReason: MediaErrorCode | null = null;
  if (availability && AUTH_AVAILABILITY[availability]) unavailableReason = AUTH_AVAILABILITY[availability] ?? null;
  else if (info.is_live === true || liveStatus === 'is_live' || liveStatus === 'post_live') unavailableReason = 'LIVE_NOT_SUPPORTED';
  else if (liveStatus === 'is_upcoming') unavailableReason = 'MEDIA_UNAVAILABLE';
  else if (duration !== null && duration > options.maxDurationSeconds) unavailableReason = 'DURATION_LIMIT_EXCEEDED';
  else if (formats.length > 0 && formats.every((f) => !f.downloadable) && rawFormats.some((f) => asRecord(f)?.has_drm === true)) {
    unavailableReason = 'DRM_PROTECTED';
  } else if (formatOptions.length === 0) unavailableReason = 'UNSUPPORTED_FORMAT';

  const uploadDateRaw = asString(info.upload_date, 8);
  const uploadDate =
    uploadDateRaw && /^\d{8}$/.test(uploadDateRaw)
      ? `${uploadDateRaw.slice(0, 4)}-${uploadDateRaw.slice(4, 6)}-${uploadDateRaw.slice(6, 8)}`
      : null;

  return {
    platform: platform.id,
    platformName: platform.name,
    extractorKey,
    id: asString(info.id, 256),
    title: asString(info.title ?? info.fulltitle, 512),
    description: asString(info.description, 5000),
    originalUrl,
    canonicalUrl: asHttpUrl(info.webpage_url),
    uploader: asString(info.uploader ?? info.channel ?? info.creator, 256),
    uploaderUrl: asHttpUrl(info.uploader_url ?? info.channel_url),
    thumbnail: asHttpUrl(info.thumbnail),
    duration,
    uploadDate,
    viewCount: asInt(info.view_count),
    likeCount: asInt(info.like_count),
    ageLimit,
    availability,
    requiresAuthentication,
    downloadable: unavailableReason === null,
    unavailableReason,
    formats,
    options: formatOptions,
    subtitles: normalizeSubtitles(info.subtitles, info.automatic_captions, asString(info.language, 32)),
  };
}
