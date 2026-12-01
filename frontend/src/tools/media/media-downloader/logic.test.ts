import type { MediaDownloadOption, MediaJob, SubtitleTrack } from '@utilix/shared';
import { describe, expect, it } from 'vitest';
import {
  buildJobRequest,
  checkUrlInput,
  fileUrl,
  formatCompactCount,
  formatDuration,
  formatEta,
  formatSpeed,
  friendlyError,
  isActiveStatus,
  jobProgressText,
  MAX_PERSISTED_JOBS,
  parsePersistedJobs,
  pollDelayMs,
  serializePersistedJobs,
  sizeLabel,
  splitOptions,
  subtitleChoices,
  thumbnailUrl,
  unavailableMessage,
} from './logic';

const option = (overrides: Partial<MediaDownloadOption>): MediaDownloadOption => ({
  formatId: '18',
  kind: 'video',
  label: '360p · MP4',
  extension: 'mp4',
  height: 360,
  fps: 30,
  videoCodec: 'avc1',
  audioCodec: 'mp4a',
  requiresMerge: false,
  fileSize: null,
  fileSizeIsEstimate: false,
  ...overrides,
});

const job = (overrides: Partial<MediaJob>): MediaJob => ({
  jobId: 'j',
  kind: 'video',
  status: 'downloading',
  platform: 'youtube',
  title: 't',
  formatId: '18',
  progress: 10,
  downloadedBytes: null,
  totalBytes: null,
  speed: null,
  eta: null,
  fileName: null,
  fileSize: null,
  mimeType: null,
  error: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  startedAt: null,
  completedAt: null,
  expiresAt: null,
  ...overrides,
});

describe('checkUrlInput', () => {
  it('treats empty and whitespace input as empty (no error)', () => {
    expect(checkUrlInput('')).toEqual({ url: '', error: null });
    expect(checkUrlInput('   \n')).toEqual({ url: '', error: null });
  });

  it('accepts http(s) links and trims them', () => {
    expect(checkUrlInput('  https://www.youtube.com/watch?v=abc  ')).toEqual({ url: 'https://www.youtube.com/watch?v=abc', error: null });
    expect(checkUrlInput('http://vimeo.com/1').url).toBe('http://vimeo.com/1');
  });

  it('prepends https:// to bare hosts', () => {
    expect(checkUrlInput('youtu.be/abc').url).toBe('https://youtu.be/abc');
  });

  it('keeps Unicode paths intact (percent-encoded)', () => {
    expect(checkUrlInput('https://example.org/vídeo').url).toBe('https://example.org/v%C3%ADdeo');
  });

  it.each([
    ['ftp://example.org/file', 'Only http:// and https:// links are supported.'],
    ['javascript:alert(1)', 'Only http:// and https:// links are supported.'],
    ['file:///etc/passwd', 'Only http:// and https:// links are supported.'],
    ['not a link', 'This doesn’t look like a valid link.'],
    ['localhost', 'This doesn’t look like a valid link.'],
    ['https://', 'This doesn’t look like a valid link.'],
  ])('rejects %s', (input, message) => {
    expect(checkUrlInput(input)).toEqual({ url: '', error: message });
  });

  it('rejects overly long input', () => {
    expect(checkUrlInput(`https://x.com/${'a'.repeat(2100)}`).error).toBe('This link is too long.');
  });
});

describe('formatting', () => {
  it.each([
    [0, '0:00'],
    [19, '0:19'],
    [65.4, '1:05'],
    [3600, '1:00:00'],
    [3725, '1:02:05'],
  ])('formatDuration(%s) = %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });

  it('returns null for unknown or invalid values', () => {
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(-1)).toBeNull();
    expect(formatDuration(Number.NaN)).toBeNull();
    expect(formatCompactCount(undefined)).toBeNull();
    expect(formatEta(null)).toBeNull();
    expect(formatSpeed(0)).toBeNull();
  });

  it('formats counts, ETA and speed', () => {
    expect(formatCompactCount(1234)).toBe('1.2K');
    expect(formatCompactCount(3_400_000)).toBe('3.4M');
    expect(formatEta(0.2)).toBe('1 s left');
    expect(formatEta(42)).toBe('42 s left');
    expect(formatEta(600)).toBe('10 min left');
    expect(formatEta(5400)).toBe('1.5 h left');
    expect(formatSpeed(2.5 * 1024 * 1024)).toBe('2.5 MB/s');
  });

  it('labels sizes as exact, estimated or unknown', () => {
    expect(sizeLabel({ fileSize: 5_800_000, fileSizeIsEstimate: false })).toBe('5.5 MB');
    expect(sizeLabel({ fileSize: 6_000_000, fileSizeIsEstimate: true })).toBe('≈ 5.7 MB');
    expect(sizeLabel({ fileSize: null, fileSizeIsEstimate: false })).toBe('Size unknown');
  });

  it('describes job progress with only the known parts', () => {
    expect(jobProgressText(job({ downloadedBytes: 1024 * 1024, totalBytes: 4 * 1024 * 1024, speed: 1024 * 1024, eta: 3 }))).toBe(
      '1.0 MB of 4.0 MB · 1.0 MB/s · 3 s left',
    );
    expect(jobProgressText(job({ downloadedBytes: 2048 }))).toBe('2.0 KB');
    expect(jobProgressText(job({}))).toBeNull();
    expect(jobProgressText(job({ status: 'processing' }))).toBe('Merging / converting…');
    expect(jobProgressText(job({ status: 'queued' }))).toBeNull();
  });
});

describe('options and requests', () => {
  it('splits options by kind preserving order', () => {
    const list = [option({ formatId: '137+140' }), option({ formatId: '140', kind: 'audio' }), option({ formatId: '18' })];
    const split = splitOptions(list);
    expect(split.video.map((o) => o.formatId)).toEqual(['137+140', '18']);
    expect(split.audio.map((o) => o.formatId)).toEqual(['140']);
    expect(splitOptions([])).toEqual({ video: [], audio: [] });
  });

  it('builds subtitle choices with distinct values for manual vs auto tracks', () => {
    const tracks: SubtitleTrack[] = [
      { language: 'en', name: 'English', automatic: false, formats: ['vtt'] },
      { language: 'en', name: null, automatic: true, formats: ['vtt'] },
    ];
    expect(subtitleChoices(tracks)).toEqual([
      { value: 'manual:en', label: 'English', language: 'en', automatic: false },
      { value: 'auto:en', label: 'en (auto-generated)', language: 'en', automatic: true },
    ]);
  });

  it('builds job requests for every tab', () => {
    expect(buildJobRequest('m1', { tab: 'video', formatId: '137+140' })).toEqual({ kind: 'video', mediaId: 'm1', formatId: '137+140' });
    expect(buildJobRequest('m1', { tab: 'audio', formatId: '140', audioFormat: 'mp3' })).toEqual({
      kind: 'audio',
      mediaId: 'm1',
      formatId: '140',
      audioFormat: 'mp3',
    });
    expect(
      buildJobRequest('m1', { tab: 'subtitle', choice: { value: 'auto:de', label: 'de', language: 'de', automatic: true }, subtitleFormat: 'srt' }),
    ).toEqual({ kind: 'subtitle', mediaId: 'm1', language: 'de', automatic: true, subtitleFormat: 'srt' });
  });
});

describe('jobs', () => {
  it('knows which statuses are active', () => {
    expect(['queued', 'inspecting', 'downloading', 'processing'].every((s) => isActiveStatus(s as MediaJob['status']))).toBe(true);
    expect(['completed', 'failed', 'cancelled', 'expired'].some((s) => isActiveStatus(s as MediaJob['status']))).toBe(false);
  });

  it('builds an encoded same-origin file URL', () => {
    expect(fileUrl('5d1ec083', 'a+b/c=')).toBe('/api/v1/media-downloader/jobs/5d1ec083/file?token=a%2Bb%2Fc%3D');
    expect(fileUrl('../x', 't')).toBe('/api/v1/media-downloader/jobs/..%2Fx/file?token=t');
  });

  it('polls faster while transferring', () => {
    expect(pollDelayMs(['queued'])).toBe(2500);
    expect(pollDelayMs(['queued', 'downloading'])).toBe(1000);
  });
});

describe('errors', () => {
  it('uses the server detail and adds a hint for known codes', () => {
    expect(friendlyError({ code: 'RATE_LIMITED', detail: 'Too many requests. Please wait and try again.', status: 429 })).toEqual({
      message: 'Too many requests. Please wait and try again.',
      hint: 'Wait a minute before trying again.',
    });
    expect(friendlyError({ code: 'SOMETHING_NEW', title: 'Bad Gateway', status: 502 })).toEqual({ message: 'Bad Gateway', hint: null });
  });

  it('explains network failures', () => {
    expect(friendlyError(null).message).toBe('Could not reach the Utilix server.');
  });

  it('explains why inspected media is not downloadable', () => {
    expect(unavailableMessage('DRM_PROTECTED')).toContain('DRM');
    expect(unavailableMessage('LIVE_NOT_SUPPORTED')).toContain('Live');
    expect(unavailableMessage(null)).toBe('No downloadable formats were found for this media.');
  });
});

describe('thumbnailUrl', () => {
  it('points at the same-origin proxy with an encoded media id', () => {
    expect(thumbnailUrl('abc_DEF-123')).toBe('/api/v1/media-downloader/thumbnails/abc_DEF-123');
    expect(thumbnailUrl('../x')).toBe('/api/v1/media-downloader/thumbnails/..%2Fx');
  });
});

describe('job persistence', () => {
  const now = Date.parse('2026-12-01T00:30:00.000Z');

  it('round-trips valid jobs and drops expired, duplicate, and malformed entries', () => {
    const valid = {
      job: job({ jobId: 'job-valid', status: 'completed', expiresAt: '2026-12-01T01:00:00.000Z' }),
      token: 'tok-1',
      label: '1080p · MP4',
    };
    const expiredByDate = {
      job: job({ jobId: 'job-old', status: 'completed', expiresAt: '2026-12-01T00:15:00.000Z' }),
      token: 'tok-2',
      label: '720p · MP4',
    };
    const expiredByStatus = {
      job: job({ jobId: 'job-exp', status: 'expired', expiresAt: null }),
      token: 'tok-3',
      label: 'Audio',
    };
    const raw = JSON.stringify([valid, valid, expiredByDate, expiredByStatus, { nope: true }, null]);
    expect(parsePersistedJobs(raw, now)).toEqual([valid]);

    const reserialized = serializePersistedJobs([valid]);
    expect(parsePersistedJobs(reserialized, now)).toEqual([valid]);
  });

  it('returns an empty list for null, empty, or corrupted storage', () => {
    expect(parsePersistedJobs(null, now)).toEqual([]);
    expect(parsePersistedJobs('', now)).toEqual([]);
    expect(parsePersistedJobs('{bad json', now)).toEqual([]);
    expect(parsePersistedJobs('{"not":"an array"}', now)).toEqual([]);
  });

  it('caps persisted jobs at MAX_PERSISTED_JOBS', () => {
    const many = Array.from({ length: MAX_PERSISTED_JOBS + 5 }, (_, index) => ({
      job: job({ jobId: `job-${index}`, status: 'queued' }),
      token: `tok-${index}`,
      label: 'Video',
    }));
    const parsed = parsePersistedJobs(serializePersistedJobs(many), now);
    expect(parsed).toHaveLength(MAX_PERSISTED_JOBS);
    expect(parsed[0]?.job.jobId).toBe('job-0');
  });
});
