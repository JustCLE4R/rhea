import { lazy } from 'react';
import { Wand2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'svg-optimizer',
  slug: 'svg-optimizer',
  name: 'SVG Optimizer & Viewer',
  shortDescription:
    'Clean, round coordinates, and minify SVG markup with byte-savings stats and safe preview.',
  description:
    'Optimize raw SVG files locally by stripping XML comments, editor metadata, scripts, and empty groups, rounding path decimals, and minifying markup — with a safe isolated Blob preview.',
  category: 'image',
  keywords: [
    'svg',
    'svgo',
    'optimize svg',
    'minify svg',
    'clean svg',
    'svg viewer',
    'vector',
    'xml',
  ],
  icon: Wand2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
