import { lazy } from 'react';
import { Send } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'api-request-builder',
  slug: 'api-request-builder',
  name: 'API Request Builder',
  shortDescription: 'Compose HTTP requests with params, headers and body; inspect status, headers and timing.',
  description:
    'Build GET/POST/PUT/PATCH/DELETE requests with query params, headers and JSON, text or form bodies, send them straight from your browser, and inspect the status, timing, headers and formatted body. Copy any request as cURL.',
  category: 'developer',
  keywords: ['http', 'rest', 'postman', 'curl', 'fetch', 'request', 'headers', 'json api', 'insomnia', 'endpoint'],
  icon: Send,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
