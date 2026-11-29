import { lazy } from 'react';
import { CaseSensitive } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'case-converter',
  slug: 'case-converter',
  name: 'Case Converter',
  shortDescription: 'Convert text instantly between camelCase, snake_case, kebab-case, Title Case, and more.',
  description:
    'Transform identifiers, headings, and multi-line text into camelCase, PascalCase, snake_case, kebab-case, CONSTANT_CASE, Title Case, Sentence case, UPPERCASE, and lowercase — handling acronyms and Unicode cleanly.',
  category: 'productivity',
  keywords: ['camelCase', 'PascalCase', 'snake_case', 'kebab-case', 'CONSTANT_CASE', 'title case', 'uppercase', 'lowercase'],
  icon: CaseSensitive,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
