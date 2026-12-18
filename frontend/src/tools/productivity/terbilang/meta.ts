import { lazy } from 'react';
import { Languages } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'terbilang',
  slug: 'terbilang',
  name: 'Terbilang',
  shortDescription: 'Write a number in words, in Indonesian or English, with an optional currency.',
  description:
    'Turn numbers into words: Indonesian terbilang (seratus, seribu, sebelas) or English, with rupiah, dollar or a custom currency word, decimals, negatives and three letter cases. Reads 1.250.000,50 and 1,250,000.50. Runs in your browser.',
  category: 'productivity',
  keywords: ['terbilang', 'number to words', 'angka', 'huruf', 'rupiah', 'kwitansi', 'invoice', 'spell number', 'cheque'],
  icon: Languages,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
