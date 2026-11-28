import { lazy } from 'react';
import { Database } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'sql-formatter',
  slug: 'sql-formatter',
  name: 'SQL Formatter',
  shortDescription: 'Beautify SQL for PostgreSQL, MySQL, SQLite, or standard SQL.',
  description:
    'Format SQL queries with a dialect-aware parser. Choose PostgreSQL, MySQL, SQLite, or standard SQL, the keyword casing, and the indentation.',
  category: 'developer',
  keywords: ['sql', 'format', 'beautify', 'prettify', 'query', 'postgres', 'postgresql', 'mysql', 'sqlite', 'database'],
  icon: Database,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
