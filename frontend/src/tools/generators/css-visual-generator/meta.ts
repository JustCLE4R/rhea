import { lazy } from 'react';
import { Layers } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'css-visual-generator',
  slug: 'css-visual-generator',
  name: 'CSS Visual Generator',
  shortDescription:
    'Interactive builder for CSS gradients, box shadows, and border radii with Tailwind output.',
  description:
    'Visually craft linear and radial CSS gradients, layered box shadows, and custom border radii with interactive sliders, live preview, syntax-highlighted CSS, and Tailwind arbitrary classes.',
  category: 'generators',
  keywords: [
    'css',
    'gradient',
    'box-shadow',
    'shadow',
    'border-radius',
    'tailwind',
    'visual',
    'generator',
  ],
  icon: Layers,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
