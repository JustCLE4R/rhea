/**
 * Trimmed `yt-dlp --dump-single-json` shapes used by deterministic tests (no network).
 * Field names/values mirror real yt-dlp output; unrelated fields are omitted.
 */

export const youtubeVideo = {
  _type: 'video',
  id: 'abc123XYZ00',
  title: 'Example Video: Part 1/2 <draft>',
  fulltitle: 'Example Video: Part 1/2 <draft>',
  description: 'An example description.',
  webpage_url: 'https://www.youtube.com/watch?v=abc123XYZ00',
  original_url: 'https://youtu.be/abc123XYZ00',
  extractor: 'youtube',
  extractor_key: 'Youtube',
  uploader: 'Example Creator',
  uploader_url: 'https://www.youtube.com/@example',
  channel: 'Example Creator',
  thumbnail: 'https://i.ytimg.com/vi/abc123XYZ00/maxresdefault.jpg',
  duration: 360,
  upload_date: '20260115',
  view_count: 123456,
  like_count: 789,
  age_limit: 0,
  availability: 'public',
  live_status: 'not_live',
  is_live: false,
  language: 'en',
  formats: [
    { format_id: 'sb0', ext: 'mhtml', vcodec: 'none', acodec: 'none', protocol: 'mhtml', format_note: 'storyboard' },
    { format_id: '139', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.5', abr: 48.8, tbr: 48.8, asr: 22050, audio_channels: 2, filesize: 2_100_000, protocol: 'https' },
    { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 129.5, tbr: 129.5, asr: 44100, audio_channels: 2, filesize: 5_800_000, protocol: 'https', language: 'en' },
    { format_id: '251', ext: 'webm', vcodec: 'none', acodec: 'opus', abr: 135.2, tbr: 135.2, asr: 48000, audio_channels: 2, filesize_approx: 6_000_000, protocol: 'https' },
    { format_id: '18', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', width: 640, height: 360, fps: 30, tbr: 500, filesize: 22_000_000, protocol: 'https' },
    { format_id: '136', ext: 'mp4', vcodec: 'avc1.4d401f', acodec: 'none', width: 1280, height: 720, fps: 30, tbr: 1500, filesize: 60_000_000, protocol: 'https' },
    { format_id: '247', ext: 'webm', vcodec: 'vp09.00.31.08', acodec: 'none', width: 1280, height: 720, fps: 30, tbr: 1800, filesize: 70_000_000, protocol: 'https' },
    { format_id: '137', ext: 'mp4', vcodec: 'avc1.640028', acodec: 'none', width: 1920, height: 1080, fps: 30, tbr: 4000, filesize: 160_000_000, protocol: 'https', dynamic_range: 'SDR' },
    { format_id: '399', ext: 'mp4', vcodec: 'av01.0.08M.08', acodec: 'none', width: 1920, height: 1080, fps: 30, tbr: 2200, filesize_approx: 90_000_000, protocol: 'https' },
    { format_id: '616', ext: 'mp4', vcodec: 'vp09.00.40.08', acodec: 'none', width: 1920, height: 1080, fps: 30, tbr: 5500, protocol: 'm3u8_native' },
  ],
  subtitles: { en: [{ ext: 'vtt', url: 'https://x', name: 'English' }, { ext: 'srv3', url: 'https://x' }] },
  automatic_captions: {
    'en-orig': [{ ext: 'vtt', url: 'https://x', name: 'English (Original)' }],
    de: [{ ext: 'vtt', url: 'https://x', name: 'German' }],
    live_chat: [{ ext: 'json', url: 'https://x' }],
  },
};

export const redditVideo = {
  id: '1abcde',
  title: 'Cat does a thing',
  webpage_url: 'https://www.reddit.com/r/cats/comments/1abcde/cat_does_a_thing/',
  extractor: 'Reddit',
  extractor_key: 'Reddit',
  uploader: 'some_user',
  duration: 12.5,
  thumbnail: 'https://external-preview.redd.it/thumb.jpg',
  formats: [
    { format_id: 'hls-audio', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', protocol: 'm3u8_native' },
    { format_id: 'dash-480', ext: 'mp4', vcodec: 'avc1.4d401e', acodec: 'none', width: 854, height: 480, protocol: 'https' },
    { format_id: 'dash-720', ext: 'mp4', vcodec: 'avc1.4d401f', acodec: 'none', width: 1280, height: 720, protocol: 'https' },
  ],
};

export const singleFileVideo = {
  id: '7300000000000000000',
  title: null,
  webpage_url: 'https://www.tiktok.com/@user/video/7300000000000000000',
  extractor_key: 'TikTok',
  duration: 'not-a-number',
  view_count: '12',
  url: 'https://v16.tiktokcdn.com/video.mp4',
  ext: 'mp4',
  format_id: 'download',
  protocol: 'https',
};

export const drmVideo = {
  id: 'drm1',
  title: 'Protected',
  extractor_key: 'Vimeo',
  formats: [
    { format_id: 'dash-1', ext: 'mp4', vcodec: 'avc1', acodec: 'none', height: 720, has_drm: true, protocol: 'http_dash_segments' },
    { format_id: 'dash-2', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', has_drm: true, protocol: 'http_dash_segments' },
  ],
};

export const liveVideo = { ...youtubeVideo, id: 'live1', is_live: true, live_status: 'is_live' };
export const membersOnlyVideo = { ...youtubeVideo, id: 'mem1', availability: 'subscriber_only' };
export const longVideo = { ...youtubeVideo, id: 'long1', duration: 50_000 };
export const playlist = { _type: 'playlist', id: 'PL1', title: 'A playlist', extractor_key: 'YoutubeTab', entries: [] };
export const genericPage = { id: 'page', title: 'Some page', extractor_key: 'Generic', url: 'https://example.com/v.mp4', ext: 'mp4' };
export const rtmpOnly = {
  id: 'rtmp1',
  title: 'Old stream',
  extractor_key: 'SomeSite',
  formats: [{ format_id: 'rtmp-1', ext: 'flv', vcodec: 'h264', acodec: 'aac', protocol: 'rtmp' }],
};
