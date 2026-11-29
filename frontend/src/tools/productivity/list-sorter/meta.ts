import { lazy } from 'react';
import { ArrowUpAZ } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'list-sorter',
  slug: 'list-sorter',
  name: 'List Sorter & Manipulator',
  shortDescription: 'Sort lines A–Z, Z–A, naturally, by length, reversed, or shuffled with prefix/suffix/quotes.',
  description:
    'Sort multi-line lists alphabetically, naturally (item2 before item10), by line length, in reverse, or cryptographically shuffled — with optional prefix, suffix, and quote wrapping.',
  category: 'productivity',
  keywords: ['sort lines', 'alphabetize', 'natural sort', 'reverse lines', 'shuffle', 'prefix', 'suffix', 'quote'],
  icon: ArrowUpAZ,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
