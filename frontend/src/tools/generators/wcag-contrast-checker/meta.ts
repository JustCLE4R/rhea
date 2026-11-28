import { lazy } from 'react';
import { Contrast } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'wcag-contrast-checker',
  slug: 'wcag-contrast-checker',
  name: 'WCAG Contrast Checker',
  shortDescription:
    'Check WCAG 2.1 AA and AAA color contrast ratios with live UI previews and shade suggestions.',
  description:
    'Evaluate foreground and background colors against WCAG 2.1 AA and AAA contrast requirements for normal text, large text, and UI components, with live previews and nearest passing shade suggestions.',
  category: 'generators',
  keywords: [
    'wcag',
    'contrast',
    'accessibility',
    'a11y',
    'aa',
    'aaa',
    'luminance',
    'color',
    'ratio',
  ],
  icon: Contrast,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
