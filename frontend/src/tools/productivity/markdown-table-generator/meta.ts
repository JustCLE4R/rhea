import { lazy } from 'react';
import { Table2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'markdown-table-generator',
  slug: 'markdown-table-generator',
  name: 'Markdown Table Generator',
  shortDescription: 'Interactive spreadsheet-like grid and CSV/TSV importer outputting Markdown, HTML, or CSV.',
  description:
    'Edit rows, columns, and column alignments interactively or paste CSV/TSV data to generate aligned Markdown tables, semantic HTML tables, or clean CSV.',
  category: 'productivity',
  keywords: ['markdown table', 'csv to markdown', 'tsv', 'html table', 'grid', 'alignment'],
  icon: Table2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
