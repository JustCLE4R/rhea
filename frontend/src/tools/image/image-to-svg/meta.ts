import { lazy } from 'react';
import { PenTool } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'image-to-svg',
  slug: 'image-to-svg',
  name: 'Image to SVG',
  shortDescription: 'Vectorize PNG/JPEG logos and illustrations into scalable SVG paths with color and detail controls.',
  description:
    'Trace raster images into SVG vector paths in your browser. Tune the number of colors, detail, smoothing and outlines, compare the original with the vector result, and download or copy the SVG.',
  category: 'image',
  keywords: ['vectorize', 'trace', 'png to svg', 'jpg to svg', 'vector', 'logo', 'potrace', 'bitmap', 'convert', 'scalable'],
  icon: PenTool,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
