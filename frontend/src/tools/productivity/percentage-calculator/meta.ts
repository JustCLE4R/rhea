import { lazy } from 'react';
import { Percent } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'percentage-calculator',
  slug: 'percentage-calculator',
  name: 'Percentage Calculator',
  shortDescription: 'Four live cards for X% of Y, what % X is of Y, % change, and reverse percentage.',
  description:
    'Instant percentage calculators for X% of Y, ratio percentage, percentage increase/decrease between two numbers, and reverse percentage before markup or discount.',
  category: 'productivity',
  keywords: ['percentage', 'percent change', 'increase', 'decrease', 'reverse percentage', 'markup', 'ratio'],
  icon: Percent,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
