import { lazy } from 'react';
import { Maximize2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'image-resizer',
  slug: 'image-resizer',
  name: 'Image Resizer',
  shortDescription:
    'Resize PNG, JPG, and WebP images by pixels or percentage with aspect-ratio lock.',
  description:
    'Resize images locally in your browser by exact pixel dimensions or percentage scale with aspect-ratio locking, resampling quality options, format conversion, and before/after file size comparison.',
  category: 'image',
  keywords: [
    'resize',
    'scale',
    'dimensions',
    'width',
    'height',
    'aspect ratio',
    'png',
    'jpg',
    'jpeg',
    'webp',
    'downsample',
  ],
  icon: Maximize2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
