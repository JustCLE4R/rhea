import { lazy } from 'react';
import { Minimize2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'image-compressor',
  slug: 'image-compressor',
  name: 'Image Compressor',
  shortDescription:
    'Compress JPEG, WebP, and PNG images locally with quality controls and batch savings.',
  description:
    'Shrink image file sizes directly in your browser with adjustable compression quality, optional maximum dimension caps, side-by-side visual comparison, and multi-file batch support.',
  category: 'image',
  keywords: [
    'compress',
    'shrink',
    'optimize',
    'reduce size',
    'jpeg',
    'jpg',
    'webp',
    'png',
    'batch',
    'quality',
  ],
  icon: Minimize2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
