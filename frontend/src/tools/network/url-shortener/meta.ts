import { lazy } from 'react';
import { Link2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'url-shortener',
  slug: 'url-shortener',
  name: 'URL Shortener',
  shortDescription: 'Turn long links into short /s/ URLs with an optional custom alias, expiry and click counts.',
  description:
    'Create short links served by this site at /s/<code>, with an optional custom alias and expiry. Links are stored on the Rhea server; a one-time owner token lets you see click counts or delete a link. Creation is access-restricted to prevent abuse.',
  category: 'network',
  keywords: ['url', 'shortener', 'short link', 'link', 'redirect', 'alias', 'tinyurl', 'bitly', 'clicks'],
  icon: Link2,
  executionMode: 'server-sync',
  component: lazy(() => import('./index')),
};
