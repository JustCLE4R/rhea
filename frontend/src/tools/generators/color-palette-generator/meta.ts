import { lazy } from 'react';
import { Palette } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'color-palette-generator',
  slug: 'color-palette-generator',
  name: 'Color Palette Generator',
  shortDescription:
    'Convert HEX, RGB, HSL, HSV, and OKLCH colors, build harmonies, and export 50–950 CSS scales.',
  description:
    'Pick or paste any color in HEX, RGB, HSL, HSV, or OKLCH to convert live across color spaces, generate harmonious palettes and Tailwind-style 50–950 shade scales, and export CSS custom properties.',
  category: 'generators',
  keywords: [
    'color',
    'palette',
    'hex',
    'rgb',
    'hsl',
    'hsv',
    'oklch',
    'tailwind',
    'shades',
    'css variables',
    'picker',
  ],
  icon: Palette,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
