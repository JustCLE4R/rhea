import { lazy } from 'react';
import { RefreshCw } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'image-format-converter',
  slug: 'image-format-converter',
  name: 'Image Format Converter',
  shortDescription:
    'Convert PNG, JPEG, WebP, BMP, and SVG images locally with custom background fill and scaling.',
  description:
    'Batch-convert images between PNG, JPEG, WebP, and 24/32-bit BMP (plus rasterize SVGs at 1x–4x scale) completely in your browser, with optional background color fill for transparent sources.',
  category: 'image',
  keywords: [
    'convert',
    'format',
    'png',
    'jpg',
    'jpeg',
    'webp',
    'bmp',
    'svg to png',
    'svg rasterize',
    'image converter',
  ],
  icon: RefreshCw,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
