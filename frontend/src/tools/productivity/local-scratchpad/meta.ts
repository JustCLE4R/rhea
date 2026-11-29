import { lazy } from 'react';
import { NotebookPen } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'local-scratchpad',
  slug: 'local-scratchpad',
  name: 'Local Scratchpad',
  shortDescription: 'Offline multi-tab Markdown and plain-text notepad saved strictly in browser storage.',
  description:
    'Jot down multi-tab Markdown or plain-text notes with instant auto-save to a tool-scoped localStorage key (Zod-validated, 500 KB cap), word counts, and .md/.txt file export.',
  category: 'productivity',
  keywords: ['scratchpad', 'notepad', 'notes', 'markdown notes', 'draft', 'offline', 'memo'],
  icon: NotebookPen,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
