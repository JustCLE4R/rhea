import { lazy } from 'react';
import { FileCode2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'image-to-base64',
  slug: 'image-to-base64',
  name: 'Image to Base64 Converter',
  shortDescription:
    'Convert images to Base64 Data URIs, HTML, and CSS snippets — or decode Base64 back to an image.',
  description:
    'Encode PNG, JPEG, WebP, GIF, BMP, or SVG files into raw Base64, Data URIs, HTML <img> tags, and CSS background-image rules, or decode Base64 strings back into downloadable images.',
  category: 'image',
  keywords: [
    'image to base64',
    'base64 to image',
    'data uri',
    'data url',
    'inline image',
    'html img',
    'css background',
  ],
  icon: FileCode2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
