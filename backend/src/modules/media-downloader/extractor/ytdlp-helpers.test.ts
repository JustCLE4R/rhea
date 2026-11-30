import { describe, expect, it } from 'vitest';
import { buildDownloadArgs, buildInspectArgs, mergeContainerFor } from './ytdlp-args';
import { classifyYtDlpError, lastErrorLine } from './ytdlp-errors';
import { parseProgressLine, ProgressAggregator } from './ytdlp-progress';

const config = { proxyUrl: 'http://127.0.0.1:40000', ffmpegPath: '/usr/bin/ffmpeg', denoPath: '/usr/local/bin/deno' };

describe('yt-dlp arguments', () => {
  it('locks down inspection: no config, no cookies, no generic extractor, proxy, URL last after --', () => {
    const args = buildInspectArgs('https://www.youtube.com/watch?v=x', config);
    expect(args).toEqual(expect.arrayContaining(['--ignore-config', '--no-cookies', '--no-playlist', '--dump-single-json', '--skip-download']));
    expect(args[args.indexOf('--use-extractors') + 1]).toBe('default,-generic');
    expect(args[args.indexOf('--proxy') + 1]).toBe('http://127.0.0.1:40000');
    expect(args[args.indexOf('--js-runtimes') + 1]).toBe('deno:/usr/local/bin/deno');
    expect(args.slice(-2)).toEqual(['--', 'https://www.youtube.com/watch?v=x']);
  });

  it('keeps hostile URLs as a single argument after --', () => {
    const hostile = 'https://x.com/a --exec "rm -rf /" $(id)';
    const args = buildInspectArgs(hostile, config);
    expect(args.at(-1)).toBe(hostile);
    expect(args.filter((a) => a === '--exec')).toHaveLength(0);
  });

  it('builds a video merge download with native downloader, size cap and fixed output name', () => {
    const args = buildDownloadArgs('https://v/x', '/data/jobs/j1', { kind: 'video', formatId: '137+140', mergeContainer: 'mp4' }, 500, config);
    expect(args[args.indexOf('-f') + 1]).toBe('137+140');
    expect(args[args.indexOf('--merge-output-format') + 1]).toBe('mp4');
    expect(args[args.indexOf('--downloader') + 1]).toBe('native');
    expect(args[args.indexOf('--max-filesize') + 1]).toBe('500');
    expect(args[args.indexOf('-o') + 1]).toMatch(/[\\/]data[\\/]jobs[\\/]j1[\\/]media\.%\(ext\)s$/);
  });

  it('only converts audio when a target format is requested', () => {
    const original = buildDownloadArgs('u', '/w', { kind: 'audio', formatId: '140', audioFormat: 'original' }, 1, config);
    expect(original).not.toContain('--extract-audio');
    const mp3 = buildDownloadArgs('u', '/w', { kind: 'audio', formatId: '140', audioFormat: 'mp3' }, 1, config);
    expect(mp3[mp3.indexOf('--audio-format') + 1]).toBe('mp3');
  });

  it('builds subtitle-only downloads', () => {
    const args = buildDownloadArgs('u', '/w', { kind: 'subtitle', language: 'en', automatic: true, subtitleFormat: 'srt' }, 1, config);
    expect(args).toEqual(expect.arrayContaining(['--skip-download', '--write-auto-subs', '--sub-langs', 'en', '--convert-subs', 'srt']));
    const noFfmpeg = buildDownloadArgs('u', '/w', { kind: 'subtitle', language: 'en', automatic: false, subtitleFormat: 'srt' }, 1, { ...config, ffmpegPath: null });
    expect(noFfmpeg).not.toContain('--convert-subs');
    expect(noFfmpeg).toContain('--write-subs');
  });

  it.each([
    ['mp4', 'm4a', 'mp4'],
    ['webm', 'webm', 'webm'],
    ['webm', 'opus', 'webm'],
    ['mp4', 'webm', 'mkv'],
    ['flv', 'm4a', 'mkv'],
  ])('merge container for %s + %s is %s', (v, a, expected) => {
    expect(mergeContainerFor(v, a)).toBe(expected);
  });
});

describe('yt-dlp error mapping', () => {
  it.each([
    ['ERROR: Unsupported URL: https://example.com/', 'UNSUPPORTED_PLATFORM'],
    ['ERROR: [youtube] abc: Private video. Sign in if you\'ve been granted access to this video', 'MEDIA_PRIVATE'],
    ['ERROR: [youtube] abc: Sign in to confirm your age. This video may be inappropriate for some users.', 'AGE_RESTRICTED'],
    ['ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies', 'EXTRACTION_FAILED'],
    ['ERROR: [youtube] abc: The uploader has not made this video available in your country', 'GEO_RESTRICTED'],
    ['ERROR: [youtube] abc: Join this channel to get access to members-only content', 'AUTHENTICATION_REQUIRED'],
    ['ERROR: [instagram] xyz: Requested content is not available, rate-limit reached or login required', 'EXTRACTION_FAILED'],
    ['ERROR: [facebook] 1: Cannot parse data; login required', 'AUTHENTICATION_REQUIRED'],
    ['ERROR: [vimeo] 1: This video is DRM protected', 'DRM_PROTECTED'],
    ['ERROR: [youtube] abc: This live event will begin in 3 hours.', 'MEDIA_UNAVAILABLE'],
    ['ERROR: [youtube] abc: Video unavailable. This video has been removed by the uploader', 'MEDIA_NOT_FOUND'],
    ['ERROR: [youtube] abc: Video unavailable', 'MEDIA_UNAVAILABLE'],
    ['ERROR: [generic] Unable to download webpage: HTTP Error 404: Not Found', 'MEDIA_NOT_FOUND'],
    ['ERROR: [download] Got error: The read operation timed out', 'EXTRACTION_TIMEOUT'],
    ['ERROR: Requested format is not available. Use --list-formats for a list of available formats', 'UNSUPPORTED_FORMAT'],
    ['ERROR: Unable to download webpage: Tunnel connection failed: 403 Forbidden', 'PRIVATE_URL_NOT_ALLOWED'],
    ['ERROR: [youtube] abc: HTTP Error 429: Too Many Requests', 'EXTRACTION_FAILED'],
    ['ERROR: something completely new', 'EXTRACTION_FAILED'],
  ])('%s → %s', (stderr, code) => {
    expect(classifyYtDlpError(`WARNING: noise\n${stderr}\n`, 'inspect').code).toBe(code);
  });

  it('maps postprocessing failures only during downloads', () => {
    const stderr = 'ERROR: Postprocessing: Conversion failed!';
    expect(classifyYtDlpError(stderr, 'download').code).toBe('PROCESSING_FAILED');
    expect(classifyYtDlpError(stderr, 'inspect').code).toBe('EXTRACTION_FAILED');
    expect(classifyYtDlpError('ERROR: boom', 'download').code).toBe('DOWNLOAD_FAILED');
  });

  it('never puts raw stderr into the client message', () => {
    const err = classifyYtDlpError('ERROR: [youtube] abc: Private video at /opt/yt-dlp/secret/path', 'inspect');
    expect(err.message).not.toContain('/opt/');
  });

  it('picks the last ERROR line', () => {
    expect(lastErrorLine('ERROR: first\nWARNING: w\nERROR: second\n')).toBe('ERROR: second');
    expect(lastErrorLine('only a line')).toBe('only a line');
  });
});

describe('progress parsing', () => {
  it('parses download and postprocess template lines, treating NA as null', () => {
    expect(parseProgressLine('UTILIX_PROGRESS|downloading|1024|4096|NA|512.5|6|137')).toEqual({
      type: 'download',
      status: 'downloading',
      downloadedBytes: 1024,
      totalBytes: 4096,
      totalBytesEstimate: null,
      speed: 512.5,
      eta: 6,
      formatId: '137',
    });
    expect(parseProgressLine('UTILIX_POSTPROCESS|started|Merger')).toEqual({ type: 'postprocess', status: 'started', postprocessor: 'Merger' });
    expect(parseProgressLine('[youtube] abc: Downloading webpage')).toBeNull();
  });

  it('aggregates sequential video+audio streams into one overall progress', () => {
    const agg = new ProgressAggregator('137+140', { '137': 800, '140': 200 });
    const p1 = agg.update({ type: 'download', status: 'downloading', downloadedBytes: 400, totalBytes: 800, totalBytesEstimate: null, speed: 100, eta: 4, formatId: '137' });
    expect(p1.progress).toBeCloseTo(38, 0); // 400/1000 * 95
    expect(p1.totalBytes).toBe(1000);
    agg.update({ type: 'download', status: 'finished', downloadedBytes: 800, totalBytes: 800, totalBytesEstimate: null, speed: null, eta: null, formatId: '137' });
    const p3 = agg.update({ type: 'download', status: 'downloading', downloadedBytes: 100, totalBytes: 200, totalBytesEstimate: null, speed: 50, eta: 2, formatId: '140' });
    expect(p3.progress).toBeCloseTo(85.5, 0); // 900/1000 * 95
    const pp = agg.update({ type: 'postprocess', status: 'started', postprocessor: 'Merger' });
    expect(pp).toMatchObject({ phase: 'processing', progress: 97 });
  });

  it('falls back to per-stream fractions when sizes are unknown', () => {
    const agg = new ProgressAggregator('a+b');
    const p = agg.update({ type: 'download', status: 'downloading', downloadedBytes: 50, totalBytes: null, totalBytesEstimate: 100, speed: null, eta: null, formatId: 'a' });
    expect(p.totalBytes).toBeNull();
    expect(p.progress).toBeCloseTo(23.8, 0); // (0.5 / 2 streams) * 95
  });
});
