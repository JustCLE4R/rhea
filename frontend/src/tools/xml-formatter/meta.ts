import { lazy } from 'react';
import { FileCode } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'xml-formatter',
  slug: 'xml-formatter',
  name: 'XML Formatter & Validator',
  shortDescription: 'Pretty-print, minify, and validate XML with line/column errors.',
  description:
    'Validate XML and pretty-print it with your choice of indentation, or minify it. Comments, CDATA sections, processing instructions and DOCTYPE are preserved, and syntax errors show the exact line and column.',
  category: 'developer',
  keywords: ['xml', 'format', 'beautify', 'prettify', 'minify', 'validate', 'svg', 'rss', 'soap', 'lint'],
  icon: FileCode,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
