import { lazy } from 'react';
import { RotateCw } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'pdf-page-organizer',
  slug: 'pdf-page-organizer',
  name: 'PDF Page Rotator & Deleter',
  shortDescription: 'Rotate individual PDF pages, reorder them, or delete unwanted pages locally.',
  description:
    'Inspect every page of a PDF to rotate (90°/180°/270°), reorder up or down, or mark unwanted pages for removal, then export a clean updated PDF locally.',
  category: 'pdf',
  keywords: ['rotate', 'delete', 'remove', 'reorder', 'organize', 'pages', 'orientation', 'rearrange'],
  icon: RotateCw,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
