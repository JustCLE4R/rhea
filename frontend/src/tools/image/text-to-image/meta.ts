import { lazy } from 'react';
import { Type } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'text-to-image',
  slug: 'text-to-image',
  name: 'Text to Image',
  shortDescription: 'Turn styled text into a downloadable picture: quotes, banners, meme text and logo text.',
  description:
    'A small editor in your browser: several text layers, bundled fonts, themes, gradient or picture backgrounds, size presets and undo. Export PNG, JPEG or WebP at 1x to 3x, or copy it. Nothing is uploaded.',
  category: 'image',
  keywords: [
    'text to image',
    'text art',
    'quote image',
    'meme text',
    'typography',
    'banner',
    'logo text',
    'text to png',
    'social post',
  ],
  icon: Type,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
