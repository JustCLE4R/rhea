import { lazy } from 'react';
import { Quote } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'string-escape',
  slug: 'string-escape',
  name: 'String Escape / Unescape',
  shortDescription: 'Escape and unescape JSON strings, JavaScript literals, regex patterns, and SQL strings.',
  description:
    'Escape raw text for safe use inside JSON strings, JavaScript string or template literals, regular expression patterns, or SQL string literals — and unescape them back to plain text.',
  category: 'developer',
  keywords: [
    'string',
    'escape',
    'unescape',
    'quotes',
    'backslash',
    'json string',
    'javascript',
    'regex escape',
    'sql string',
    'literal',
  ],
  icon: Quote,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
