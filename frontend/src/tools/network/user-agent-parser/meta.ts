import { lazy } from 'react';
import { Monitor } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'user-agent-parser',
  slug: 'user-agent-parser',
  name: 'User-Agent Inspector',
  shortDescription:
    'Parse browser, rendering engine, OS, device type, and CPU architecture from User-Agent strings.',
  description:
    'Inspect your current browser User-Agent or paste any desktop, mobile, bot, or CLI User-Agent string to identify Browser, Engine, Operating System, Device category, and CPU architecture.',
  category: 'network',
  keywords: [
    'user-agent',
    'ua parser',
    'browser detection',
    'os version',
    'bot user agent',
    'crawler',
    'navigator.useragent',
  ],
  icon: Monitor,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
