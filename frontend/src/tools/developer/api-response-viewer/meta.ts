import { lazy } from 'react';
import { FileSearch } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'api-response-viewer',
  slug: 'api-response-viewer',
  name: 'API Response Viewer',
  shortDescription: 'Paste a raw HTTP response to inspect status, headers, body tree, caching and security headers.',
  description:
    'Paste a full raw HTTP response (from curl -i or DevTools) to see the status and redirect chain, a headers table, a collapsible JSON tree or formatted body, and insights on caching, CORS, cookies and security headers.',
  category: 'developer',
  keywords: ['http', 'response', 'headers', 'curl -i', 'raw', 'status code', 'cors', 'set-cookie', 'cache-control', 'inspect'],
  icon: FileSearch,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
