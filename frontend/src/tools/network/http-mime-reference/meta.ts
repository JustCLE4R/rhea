import { lazy } from 'react';
import { BookOpen } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'http-mime-reference',
  slug: 'http-mime-reference',
  name: 'HTTP Status & MIME Reference',
  shortDescription:
    'Instant searchable HTTP status codes (1xx–5xx) and bidirectional file extension ↔ MIME lookup.',
  description:
    'Search standard HTTP status codes with typical causes, cacheability, and retry hints, or look up file extensions and Content-Type MIME types bidirectionally.',
  category: 'network',
  keywords: [
    'http status codes',
    'mime types',
    'content-type',
    '404',
    '502',
    '429',
    '200',
    '301',
    'file extension',
    'media type',
  ],
  icon: BookOpen,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
