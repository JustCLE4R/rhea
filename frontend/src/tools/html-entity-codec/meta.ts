import { lazy } from 'react';
import { Ampersand } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'html-entity-codec',
  slug: 'html-entity-codec',
  name: 'HTML Entity Encoder / Decoder',
  shortDescription: 'Escape and unescape HTML entities: named, decimal, and hexadecimal.',
  description:
    'Escape text for safe use in HTML, or decode named (&amp;copy;), decimal (&amp;#169;) and hex (&amp;#xA9;) entities back to characters. Optionally encode all non-ASCII characters.',
  category: 'developer',
  keywords: ['html', 'entity', 'entities', 'escape', 'unescape', 'encode', 'decode', 'xss', 'amp', 'nbsp'],
  icon: Ampersand,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
