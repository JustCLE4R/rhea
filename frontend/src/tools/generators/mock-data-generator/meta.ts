import { lazy } from 'react';
import { Table2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'mock-data-generator',
  slug: 'mock-data-generator',
  name: 'Lorem Ipsum & Mock Data Generator',
  shortDescription: 'Generate Lorem Ipsum placeholder text or realistic JSON, CSV, and SQL mock datasets.',
  description:
    'Create paragraphs, sentences, or words of Lorem Ipsum text, or generate realistic structured mock records (names, emails, UUIDs, roles, dates, booleans, and prices) exported as JSON, CSV, or SQL INSERT statements.',
  category: 'generators',
  keywords: [
    'lorem ipsum',
    'placeholder text',
    'mock data',
    'fake data',
    'test data',
    'seed sql',
    'sample json',
    'sample csv',
  ],
  icon: Table2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
