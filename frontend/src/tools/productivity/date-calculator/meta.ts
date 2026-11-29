import { lazy } from 'react';
import { CalendarDays } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'date-calculator',
  slug: 'date-calculator',
  name: 'Date & Duration Calculator',
  shortDescription: 'Calculate exact date differences, business days, add/subtract spans, and exact age.',
  description:
    'Pure UTC calendar calculator for exact years/months/days and weekday differences between dates, adding or subtracting calendar or business days, and exact age + next-birthday countdown.',
  category: 'productivity',
  keywords: ['date difference', 'days between dates', 'business days', 'add days', 'age calculator', 'birthday'],
  icon: CalendarDays,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
