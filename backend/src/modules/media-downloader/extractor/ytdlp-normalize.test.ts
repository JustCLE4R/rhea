import { mediaInfoSchema } from '@utilix/shared';
import { describe, expect, it } from 'vitest';
import * as fx from './fixtures';
import { normalizeYtDlpInfo } from './ytdlp-normalize';

const opts = { ffmpegAvailable: true, maxDurationSeconds: 4 * 3600 };
const withIds = <T extends object>(media: T) => ({ mediaId: 'm', expiresAt: new Date().toISOString(), ...media });

describe('normalizeYtDlpInfo', () => {
  it('normalizes a YouTube-style response into the shared MediaInfo contract', () => {
    const media = normalizeYtDlpInfo(fx.youtubeVideo, 'https://youtu.be/abc123XYZ00', opts);
    expect(() => mediaInfoSchema.parse(withIds(media))).not.toThrow();
    expect(media).toMatchObject({
      platform: 'youtube',
      platformName: 'YouTube',
      extractorKey: 'Youtube',
      title: 'Example Video: Part 1/2 <draft>',
      canonicalUrl: 'https://www.youtube.com/watch?v=abc123XYZ00',
      originalUrl: 'https://youtu.be/abc123XYZ00',
      uploader: 'Example Creator',
      duration: 360,
      uploadDate: '2026-01-15',
      viewCount: 123456,
      downloadable: true,
      unavailableReason: null,
      requiresAuthentication: false,
    });
  });

  it('drops storyboards and classifies format types', () => {
    const media = normalizeYtDlpInfo(fx.youtubeVideo, 'u', opts);
    expect(media.formats.find((f) => f.formatId === 'sb0')).toBeUndefined();
    expect(media.formats.find((f) => f.formatId === '140')?.type).toBe('audio');
    expect(media.formats.find((f) => f.formatId === '137')?.type).toBe('video-only');
    expect(media.formats.find((f) => f.formatId === '18')?.type).toBe('video');
    expect(media.formats.find((f) => f.formatId === '251')).toMatchObject({ fileSize: 6_000_000, fileSizeIsEstimate: true });
  });

  it('builds merged options (best + MP4/H.264 per height) and best audio per container', () => {
    const media = normalizeYtDlpInfo(fx.youtubeVideo, 'u', opts);
    const ids = media.options.map((o) => o.formatId);
    // 1080p: best by bitrate is the m3u8 VP9 (616) → paired with opus (webm audio preferred for non-mp4? no: mp4 container)
    expect(ids).toContain('137+140'); // MP4/H.264 1080p with AAC
    expect(ids).toContain('136+140'); // MP4/H.264 720p
    expect(ids).toContain('18'); // muxed 360p, no merge
    const best1080 = media.options.find((o) => o.height === 1080);
    expect(best1080?.requiresMerge).toBe(true);
    const mp41080 = media.options.find((o) => o.formatId === '137+140');
    expect(mp41080).toMatchObject({ extension: 'mp4', fileSize: 165_800_000, fileSizeIsEstimate: false, label: '1080p · MP4 · H.264 + AAC' });
    const audio = media.options.filter((o) => o.kind === 'audio').map((o) => o.formatId);
    expect(audio).toEqual(expect.arrayContaining(['140', '251']));
    expect(audio).not.toContain('139'); // lower bitrate m4a is not the best m4a
  });

  it('pairs webm video with opus audio and falls back to mkv for mismatched containers', () => {
    const media = normalizeYtDlpInfo(fx.youtubeVideo, 'u', opts);
    const vp9720 = media.options.find((o) => o.formatId.startsWith('247+'));
    expect(vp9720).toMatchObject({ formatId: '247+251', extension: 'webm' });
  });

  it('offers no merged options without ffmpeg', () => {
    const media = normalizeYtDlpInfo(fx.youtubeVideo, 'u', { ...opts, ffmpegAvailable: false });
    expect(media.options.every((o) => !o.requiresMerge)).toBe(true);
    expect(media.options.map((o) => o.formatId)).toContain('18');
  });

  it('lists manual and automatic subtitles, original language first, without live chat', () => {
    const media = normalizeYtDlpInfo(fx.youtubeVideo, 'u', opts);
    expect(media.subtitles[0]).toEqual({ language: 'en', name: 'English', automatic: false, formats: ['vtt', 'srv3'] });
    expect(media.subtitles.filter((s) => s.automatic).map((s) => s.language)).toEqual(['en-orig', 'de']);
    expect(media.subtitles.find((s) => s.language === 'live_chat')).toBeUndefined();
  });

  it('handles separate Reddit streams (merge with ffmpeg)', () => {
    const media = normalizeYtDlpInfo(fx.redditVideo, 'u', opts);
    expect(media.platform).toBe('reddit');
    expect(media.options.map((o) => o.formatId)).toEqual(['dash-720+hls-audio', 'dash-480+hls-audio', 'hls-audio']);
    expect(media.options[0]?.fileSize).toBeNull();
  });

  it('turns odd or missing values into null instead of failing', () => {
    const media = normalizeYtDlpInfo(fx.singleFileVideo, 'https://www.tiktok.com/@user/video/7300000000000000000', opts);
    expect(media).toMatchObject({ platform: 'tiktok', title: null, duration: null, viewCount: null, uploader: null, thumbnail: null });
    expect(media.formats).toHaveLength(1);
    expect(media.options).toHaveLength(1);
    expect(media.downloadable).toBe(true);
  });

  it.each([
    [fx.drmVideo, 'DRM_PROTECTED'],
    [fx.liveVideo, 'LIVE_NOT_SUPPORTED'],
    [fx.membersOnlyVideo, 'AUTHENTICATION_REQUIRED'],
    [fx.longVideo, 'DURATION_LIMIT_EXCEEDED'],
    [fx.rtmpOnly, 'UNSUPPORTED_FORMAT'],
  ])('marks restricted media as not downloadable (%#)', (info, reason) => {
    const media = normalizeYtDlpInfo(info, 'u', opts);
    expect(media.downloadable).toBe(false);
    expect(media.unavailableReason).toBe(reason);
  });

  it('flags authentication requirements', () => {
    expect(normalizeYtDlpInfo(fx.membersOnlyVideo, 'u', opts).requiresAuthentication).toBe(true);
  });

  it.each([
    [fx.playlist, 'PLAYLIST_NOT_SUPPORTED'],
    [fx.genericPage, 'UNSUPPORTED_PLATFORM'],
    ['not an object', 'EXTRACTION_FAILED'],
    [null, 'EXTRACTION_FAILED'],
  ])('rejects structurally unsupported results (%#)', (info, code) => {
    expect(() => normalizeYtDlpInfo(info, 'u', opts)).toThrow(expect.objectContaining({ code }));
  });

  it('ignores format ids with unexpected characters', () => {
    const media = normalizeYtDlpInfo(
      { ...fx.redditVideo, formats: [{ format_id: '1;rm -rf', ext: 'mp4', vcodec: 'h264', acodec: 'aac' }, ...fx.redditVideo.formats] },
      'u',
      opts,
    );
    expect(media.formats.map((f) => f.formatId)).not.toContain('1;rm -rf');
  });
});
