import { lazy } from 'react';
import { Crop } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'image-cropper',
  slug: 'image-cropper',
  name: 'Image Cropper & Rotator',
  shortDescription:
    'Crop, rotate 90°, and flip images locally with aspect-ratio presets and PNG/JPG/WebP export.',
  description:
    'Interactively crop photos with Free, 1:1, 16:9, 4:3, and 9:16 aspect-ratio presets, rotate in 90-degree steps, flip horizontally or vertically, and export cleanly in your browser.',
  category: 'image',
  keywords: [
    'crop',
    'rotate',
    'flip',
    'mirror',
    'aspect ratio',
    '16:9',
    '1:1',
    'square',
    'trim',
    'photo',
  ],
  icon: Crop,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
