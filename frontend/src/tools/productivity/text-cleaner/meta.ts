import { lazy } from 'react';
import { Sparkles } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'text-cleaner',
  slug: 'text-cleaner',
  name: 'Text Cleaner',
  shortDescription: 'Trim lines, collapse extra spaces, remove blank lines, and strip HTML or diacritics.',
  description:
    'Clean messy copied text in one pass: trim leading/trailing whitespace, collapse repeated spaces, drop blank lines, strip HTML tags safely, remove accents, or strip non-ASCII characters.',
  category: 'productivity',
  keywords: ['clean', 'whitespace', 'trim', 'strip html', 'remove blank lines', 'accents', 'diacritics', 'ascii'],
  icon: Sparkles,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
