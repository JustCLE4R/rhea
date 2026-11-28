import { lazy } from 'react';
import { Regex } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'regex-tester',
  slug: 'regex-tester',
  name: 'Regex Tester & Debugger',
  shortDescription: 'Test JavaScript regular expressions with live highlighting, groups, and replace preview.',
  description:
    'Write a JavaScript regular expression and see matches highlighted live, inspect numbered and named capture groups, toggle flags (g, i, m, s, u), and preview replacements. Runs in a Web Worker with a timeout, so catastrophic patterns cannot freeze the page.',
  category: 'developer',
  keywords: ['regex', 'regexp', 'regular expression', 'pattern', 'match', 'capture groups', 'replace', 'test', 'debug'],
  icon: Regex,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
