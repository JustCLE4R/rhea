import { lazy } from 'react';
import { Minimize2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'pdf-compressor',
  slug: 'pdf-compressor',
  name: 'PDF Compressor',
  shortDescription: 'Make a PDF smaller in your browser, keeping its text or turning pages into images.',
  description:
    'Shrink a PDF locally: Keep text re-encodes the images inside it and leaves text, links, bookmarks and forms alone; Pages as images rebuilds it from JPEG pages for the biggest saving. The file never leaves your device.',
  category: 'pdf',
  keywords: ['compress', 'reduce', 'shrink', 'smaller', 'size', 'optimize', 'pdf', 'scan'],
  icon: Minimize2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
