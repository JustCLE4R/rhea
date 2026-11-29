import { lazy } from 'react';
import { ListFilter } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'duplicate-line-remover',
  slug: 'duplicate-line-remover',
  name: 'Duplicate Line Remover & Frequency Counter',
  shortDescription: 'Deduplicate text lines with case/trim controls and inspect duplicate line frequencies.',
  description:
    'Remove duplicate lines while keeping either the first or last occurrence, optionally trimming whitespace or ignoring case and blank lines, with a full line-frequency breakdown.',
  category: 'productivity',
  keywords: ['dedupe', 'deduplicate', 'unique lines', 'remove duplicates', 'frequency', 'list'],
  icon: ListFilter,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
