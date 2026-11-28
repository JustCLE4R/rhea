import { lazy } from 'react';
import { Stamp } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'image-watermark',
  slug: 'image-watermark',
  name: 'Image Watermark Tool',
  shortDescription:
    'Overlay custom text or a logo watermark onto photos with corner, center, or tiled grid layouts.',
  description:
    'Add customizable text or image logo watermarks locally in your browser with corner, center, and diagonal tiled-grid presets, opacity, size, rotation, and full-resolution Canvas export.',
  category: 'image',
  keywords: [
    'watermark',
    'stamp',
    'copyright',
    'overlay logo',
    'text on image',
    'tiled watermark',
    'brand photo',
  ],
  icon: Stamp,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
