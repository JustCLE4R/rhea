import { lazy } from 'react';
import { FileCog } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'env-formatter',
  slug: 'env-formatter',
  name: '.env Formatter & Sanitizer',
  shortDescription: 'Format, validate, sort, deduplicate, and strip secrets from .env files.',
  description:
    'Validate dotenv syntax, highlight duplicate keys with line numbers, sort variables alphabetically, and generate a safe .env.example with secret values stripped or replaced by placeholders. Everything stays in your browser.',
  category: 'developer',
  keywords: [
    'env',
    'dotenv',
    '.env',
    '.env.example',
    'environment variables',
    'format',
    'sanitize',
    'secrets',
    'duplicate keys',
    'config',
  ],
  icon: FileCog,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
