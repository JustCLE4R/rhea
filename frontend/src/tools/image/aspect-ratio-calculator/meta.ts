import { lazy } from 'react';
import { Scaling } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'aspect-ratio-calculator',
  slug: 'aspect-ratio-calculator',
  name: 'Aspect Ratio Calculator',
  shortDescription:
    'Calculate reduced GCD aspect ratios, proportional dimensions, presets, and CSS rules.',
  description:
    'Compute simplified aspect ratios (16:9, 4:3, 21:9), solve proportional missing widths or heights when scaling media, apply video/social resolution presets, and copy CSS aspect-ratio rules.',
  category: 'image',
  keywords: [
    'aspect ratio',
    '16:9',
    '4:3',
    '9:16',
    '21:9',
    'resolution',
    '1080p',
    '4k',
    'dimensions',
    'gcd',
  ],
  icon: Scaling,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
