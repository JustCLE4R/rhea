import { lazy } from 'react';
import { Network } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'database-schema-visualizer',
  slug: 'database-schema-visualizer',
  name: 'Database Schema Visualizer',
  shortDescription: 'Draw an interactive ER diagram from SQL DDL or a Prisma schema and export it as SVG.',
  description:
    'Paste SQL CREATE TABLE statements or a Prisma schema to get an automatically laid-out entity-relationship diagram with primary and foreign keys. Pan, zoom, highlight relations, and export a clean SVG.',
  category: 'developer',
  keywords: ['erd', 'er diagram', 'entity relationship', 'database', 'schema', 'prisma', 'ddl', 'foreign key', 'diagram', 'svg'],
  icon: Network,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
