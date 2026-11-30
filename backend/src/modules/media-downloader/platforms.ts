import type { MediaPlatform } from '@utilix/shared';

/**
 * Known platforms (for display and quick host detection). Detection is advisory: the
 * authoritative check is the extractor yt-dlp actually picked (`extractor_key`), and the
 * generic "any web page" extractor is always disabled.
 */
interface PlatformDefinition extends MediaPlatform {
  /** yt-dlp extractor keys (case-insensitive prefix match), e.g. `Youtube`, `YoutubeShorts`. */
  extractorPrefixes: readonly string[];
}

export const PLATFORMS: readonly PlatformDefinition[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    domains: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    extractorPrefixes: ['youtube'],
    notes: 'Public videos and Shorts. Age-restricted, members-only and private videos need sign-in and are refused.',
  },
  {
    id: 'facebook',
    name: 'Facebook',
    domains: ['facebook.com', 'fb.watch', 'fb.com'],
    extractorPrefixes: ['facebook'],
    notes: 'Public videos and reels only; many posts require login.',
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    domains: ['x.com', 'twitter.com'],
    extractorPrefixes: ['twitter'],
    notes: 'Public posts with video. Protected accounts and some content need login.',
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
    extractorPrefixes: ['tiktok'],
    notes: 'Public videos. TikTok frequently changes its site, so extraction can break until yt-dlp is updated.',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    domains: ['instagram.com', 'instagr.am'],
    extractorPrefixes: ['instagram'],
    notes: 'Public posts/reels only; Instagram often requires login and rate-limits servers.',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    domains: ['reddit.com', 'redd.it', 'v.redd.it'],
    extractorPrefixes: ['reddit'],
    notes: 'Reddit-hosted videos (separate video/audio streams merged with ffmpeg).',
  },
  {
    id: 'pinterest',
    name: 'Pinterest',
    domains: ['pinterest.com', 'pin.it'],
    extractorPrefixes: ['pinterest'],
    notes: 'Video pins.',
  },
  {
    id: 'vimeo',
    name: 'Vimeo',
    domains: ['vimeo.com', 'player.vimeo.com'],
    extractorPrefixes: ['vimeo'],
    notes: 'Public videos. Password-protected or private videos are refused.',
  },
  {
    id: 'dailymotion',
    name: 'Dailymotion',
    domains: ['dailymotion.com', 'dai.ly'],
    extractorPrefixes: ['dailymotion'],
    notes: null,
  },
  {
    id: 'twitch',
    name: 'Twitch',
    domains: ['twitch.tv', 'clips.twitch.tv'],
    extractorPrefixes: ['twitch'],
    notes: 'Clips and past broadcasts (VODs). Live streams and subscriber-only VODs are refused.',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    domains: ['soundcloud.com'],
    extractorPrefixes: ['soundcloud'],
    notes: 'Freely streamable tracks only (no Go+ / DRM tracks).',
  },
  {
    id: 'bilibili',
    name: 'Bilibili',
    domains: ['bilibili.com', 'b23.tv'],
    extractorPrefixes: ['bili'],
    notes: null,
  },
];

export function listPlatforms(): MediaPlatform[] {
  return PLATFORMS.map(({ id, name, domains, notes }) => ({ id, name, domains: [...domains], notes }));
}

/** Best-effort platform from the URL host (used before extraction, e.g. for logs). */
export function detectPlatformFromHost(hostname: string): PlatformDefinition | null {
  const host = hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  return PLATFORMS.find((p) => p.domains.some((d) => host === d || host.endsWith(`.${d}`))) ?? null;
}

/** Platform id + display name from yt-dlp's `extractor_key`; unknown site extractors map to their own key. */
export function platformFromExtractor(extractorKey: string): { id: string; name: string } {
  const key = extractorKey.toLowerCase();
  const known = PLATFORMS.find((p) => p.extractorPrefixes.some((prefix) => key.startsWith(prefix)));
  if (known) return { id: known.id, name: known.name };
  const id = key.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'other';
  return { id, name: extractorKey };
}

/** Extractors that fetch arbitrary pages. They are disabled via `--use-extractors` and rejected if seen. */
export const GENERIC_EXTRACTOR_KEYS: ReadonlySet<string> = new Set(['generic', 'genericiframe', 'html5mediaembed']);

export function isGenericExtractor(extractorKey: string): boolean {
  return GENERIC_EXTRACTOR_KEYS.has(extractorKey.toLowerCase());
}
