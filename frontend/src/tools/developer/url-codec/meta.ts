import { lazy } from 'react';
import { Link2 } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'url-codec',
  slug: 'url-codec',
  name: 'URL Encoder / Decoder & Query Parser',
  shortDescription: 'Percent-encode or decode URLs and edit query parameters in a table.',
  description:
    'Encode or decode a full URL or a single URI component, then inspect, edit, add, or remove query parameters in a table and rebuild the URL.',
  category: 'developer',
  keywords: ['url', 'uri', 'encode', 'decode', 'percent encoding', 'query string', 'querystring', 'params', 'urlencode', 'search params'],
  icon: Link2,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
