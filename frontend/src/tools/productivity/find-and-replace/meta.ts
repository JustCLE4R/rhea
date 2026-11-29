import { lazy } from 'react';
import { Replace } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'find-and-replace',
  slug: 'find-and-replace',
  name: 'Bulk Find & Replace',
  shortDescription: 'Multi-line plain-text or regex find and replace with capture groups and ReDoS timeout safety.',
  description:
    'Search and replace across large text blocks using literal strings or regular expressions with case-sensitive, multiline, global, and capture-group ($1, $&) support — protected by a Web Worker timeout.',
  category: 'productivity',
  keywords: ['find', 'replace', 'search', 'regex', 'substitute', 'capture groups', 'bulk'],
  icon: Replace,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
