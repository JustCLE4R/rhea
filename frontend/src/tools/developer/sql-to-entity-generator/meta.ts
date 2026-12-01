import { lazy } from 'react';
import { DatabaseZap } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'sql-to-entity-generator',
  slug: 'sql-to-entity-generator',
  name: 'SQL to Entity Generator',
  shortDescription: 'Turn CREATE TABLE DDL into TypeScript, Zod, Prisma, TypeORM, JPA or EF Core code.',
  description:
    'Paste MySQL, PostgreSQL, SQLite or SQL Server CREATE TABLE statements and generate TypeScript interfaces, Zod schemas, Prisma models, TypeORM entities, Java JPA classes or C# EF Core classes, including primary keys, defaults and foreign-key relations.',
  category: 'developer',
  keywords: ['ddl', 'create table', 'orm', 'prisma', 'typeorm', 'zod', 'jpa', 'hibernate', 'entity framework', 'model', 'codegen', 'schema'],
  icon: DatabaseZap,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
