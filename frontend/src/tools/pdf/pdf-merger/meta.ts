import { lazy } from 'react';
import { Combine } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'pdf-merger',
  slug: 'pdf-merger',
  name: 'PDF Merger',
  shortDescription: 'Combine multiple PDF documents in custom order locally in your browser.',
  description:
    'Merge two or more PDF files in any order with drag-and-drop or keyboard reordering. Everything runs locally in memory — your documents are never uploaded.',
  category: 'pdf',
  keywords: ['merge', 'combine', 'join', 'concatenate', 'binder', 'pages', 'document'],
  icon: Combine,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
