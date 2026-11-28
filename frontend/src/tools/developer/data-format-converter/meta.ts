import { lazy } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'data-format-converter',
  slug: 'data-format-converter',
  name: 'JSON / YAML / TOML / CSV Converter',
  shortDescription: 'Convert data between JSON, YAML, TOML, and CSV with precise parse errors.',
  description:
    'Convert structured data in any direction between JSON, YAML, TOML, and CSV. Choose the indentation, swap direction in one click, and get line/column parse errors.',
  category: 'developer',
  keywords: ['json', 'yaml', 'yml', 'toml', 'csv', 'convert', 'converter', 'transform', 'config', 'spreadsheet'],
  icon: ArrowRightLeft,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
