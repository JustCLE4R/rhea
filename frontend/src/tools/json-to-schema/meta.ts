import { lazy } from 'react';
import { FileCode2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'json-to-schema',
  slug: 'json-to-schema',
  name: 'JSON to TypeScript & Zod',
  shortDescription: 'Generate TypeScript interfaces or Zod schemas from sample JSON.',
  description:
    'Paste sample JSON and get TypeScript interfaces or Zod schemas. Infers nested types, optional fields from arrays of objects, nullable values, and unions.',
  category: 'developer',
  keywords: ['json', 'typescript', 'ts', 'zod', 'schema', 'interface', 'types', 'generate', 'codegen', 'quicktype'],
  icon: FileCode2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
