import { lazy } from 'react';
import { Scissors } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'pdf-splitter',
  slug: 'pdf-splitter',
  name: 'PDF Splitter & Page Extractor',
  shortDescription: 'Extract custom page ranges into one PDF or split pages/chunks into a ZIP archive.',
  description:
    'Extract selected page ranges (e.g. 1-3, 5, 8-10) into a single PDF or burst a document into individual pages or fixed-size chunks packaged as a ZIP archive — 100% locally.',
  category: 'pdf',
  keywords: ['split', 'extract', 'pages', 'range', 'burst', 'chunk', 'separate', 'slice'],
  icon: Scissors,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
