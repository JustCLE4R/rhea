import { lazy } from 'react';
import { IdCard } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'uuid-generator',
  slug: 'uuid-generator',
  name: 'UUID / ULID / NanoID Generator',
  shortDescription: 'Bulk generate UUID v4, time-ordered UUID v7, ULID, and NanoIDs, plus inspect IDs.',
  description:
    'Generate up to 100 cryptographically secure UUID v4, monotonic RFC 9562 UUID v7, sortable ULIDs, or custom-alphabet NanoIDs — and inspect existing identifiers to decode version, variant, and embedded timestamps.',
  category: 'generators',
  keywords: [
    'uuid',
    'uuidv4',
    'uuidv7',
    'ulid',
    'nanoid',
    'guid',
    'identifier',
    'unique id',
    'inspect',
  ],
  icon: IdCard,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
