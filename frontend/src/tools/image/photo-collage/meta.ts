import { lazy } from 'react';
import { LayoutGrid } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'photo-collage',
  slug: 'photo-collage',
  name: 'Photo Collage',
  shortDescription: 'Arrange many photos on one canvas: move, resize, crop, rotate and style them, then export.',
  description:
    'A small editor in your browser: add many photos at once, drag them into place, resize, trim and crop them, rotate them, give them borders, rounded corners and shadows, then export PNG, JPEG or WebP at 1x to 3x or copy it. Phone photos open the right way up and the exported picture carries no camera or location data. Nothing is uploaded.',
  category: 'image',
  keywords: [
    'photo collage',
    'collage',
    'photo grid',
    'picture collage',
    'combine photos',
    'arrange photos',
    'crop photo',
    'rotate photo',
    'photo layout',
    'moodboard',
    'image editor',
  ],
  icon: LayoutGrid,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
