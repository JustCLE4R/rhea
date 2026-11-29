import { lazy } from 'react';
import { WholeWord } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'word-counter',
  slug: 'word-counter',
  name: 'Word, Character & Reading Time Counter',
  shortDescription: 'Count words, characters, sentences, reading/speaking time, and top keyword density.',
  description:
    'Analyze text in real time for words, characters (with and without spaces), UTF-8 bytes, sentences, paragraphs, lines, reading/speaking time, and keyword frequency.',
  category: 'productivity',
  keywords: ['word count', 'character count', 'reading time', 'speaking time', 'keyword density', 'paragraphs'],
  icon: WholeWord,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
