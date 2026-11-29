import { lazy } from 'react';
import { Clock } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'timestamp-converter',
  slug: 'timestamp-converter',
  name: 'Timestamp & Timezone Converter',
  shortDescription: 'Convert Unix seconds/ms, ISO-8601, and wall-clock dates across IANA timezones with a live clock.',
  description:
    'Live Unix epoch clock (with pause/copy) and bidirectional converter between Unix seconds, milliseconds, ISO-8601 strings, and human-readable dates across global IANA timezones.',
  category: 'productivity',
  keywords: ['unix timestamp', 'epoch', 'iso 8601', 'timezone', 'utc', 'milliseconds', 'date converter'],
  icon: Clock,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
