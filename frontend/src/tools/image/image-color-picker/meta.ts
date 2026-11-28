import { lazy } from 'react';
import { Pipette } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'image-color-picker',
  slug: 'image-color-picker',
  name: 'Image Color Picker',
  shortDescription:
    'Pick exact pixel HEX/RGB/HSL values with a magnified loupe and extract dominant palettes.',
  description:
    'Hover and click any pixel in an uploaded image using a zoomed pixel loupe to copy exact HEX, RGB, and HSL codes, and automatically extract the top dominant colors via median-cut quantization.',
  category: 'image',
  keywords: [
    'eyedropper',
    'color picker',
    'pixel color',
    'dominant colors',
    'palette from image',
    'extract colors',
    'loupe',
    'hex from image',
  ],
  icon: Pipette,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
