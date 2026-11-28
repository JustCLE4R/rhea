import { lazy } from 'react';
import { FileType } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'markdown-previewer',
  slug: 'markdown-previewer',
  name: 'Markdown Live Previewer',
  shortDescription: 'Live GitHub-flavored Markdown preview with word count and safe HTML export.',
  description:
    'Write GitHub-flavored Markdown (tables, task lists, strikethrough, fenced code) and see a live preview. The rendered HTML is always sanitized, remote images are blocked unless you allow them, and you can export a standalone HTML file.',
  category: 'developer',
  keywords: ['markdown', 'md', 'gfm', 'preview', 'readme', 'html', 'render', 'editor', 'word count'],
  icon: FileType,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
