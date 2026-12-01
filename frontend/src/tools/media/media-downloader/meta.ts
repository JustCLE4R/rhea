import { lazy } from 'react';
import { CloudDownload } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'media-downloader',
  slug: 'media-downloader',
  name: 'Media Downloader',
  shortDescription: 'Save public videos, audio and subtitles from YouTube, TikTok, X, Reddit, Vimeo and more.',
  description:
    'Paste a link to public media, pick a quality, and download it as video, audio (optionally converted) or subtitles. Processing runs on the Utilix server; files are deleted automatically after about an hour.',
  category: 'media',
  keywords: ['youtube', 'video', 'audio', 'mp3', 'mp4', 'save', 'tiktok', 'reddit', 'vimeo', 'twitter', 'x', 'yt-dlp', 'subtitles'],
  icon: CloudDownload,
  executionMode: 'server-async',
  component: lazy(() => import('./index')),
};
