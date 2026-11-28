import { lazy } from 'react';
import { Braces } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'json-formatter',
  slug: 'json-formatter',
  name: 'JSON Formatter & Validator',
  shortDescription: 'Pretty-print, minify, sort keys, and validate JSON with precise error locations.',
  description:
    'Format JSON with 2-space, 4-space, or tab indentation, minify it, or sort keys alphabetically. Invalid JSON is reported with the exact line and column of the problem.',
  category: 'developer',
  keywords: ['json', 'format', 'beautify', 'prettify', 'minify', 'validate', 'lint', 'sort keys', 'pretty print'],
  icon: Braces,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
