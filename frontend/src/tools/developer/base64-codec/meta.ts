import { lazy } from 'react';
import { Binary } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'base64-codec',
  slug: 'base64-codec',
  name: 'Base64 Encoder / Decoder',
  shortDescription: 'Encode and decode Base64 with full UTF-8 and emoji support, plus URL-safe mode.',
  description:
    'Convert text to and from Base64 using UTF-8, so any Unicode text (including emoji) round-trips safely. Supports the URL-safe alphabet (RFC 4648 §5) and optional padding.',
  category: 'developer',
  keywords: ['base64', 'encode', 'decode', 'btoa', 'atob', 'url-safe', 'base64url', 'utf-8', 'converter'],
  icon: Binary,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
