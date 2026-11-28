import { lazy } from 'react';
import { Shuffle } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'random-generator',
  slug: 'random-generator',
  name: 'Random Number & String Generator',
  shortDescription: 'Cryptographically secure random integers, tokens, hex/Base64URL strings, coins, and dice.',
  description:
    'Generate unbiased random integers in any range (with or without duplicates), custom-charset strings, hex or Base64URL tokens, and quick cryptographic coin flips and dice rolls.',
  category: 'generators',
  keywords: [
    'random',
    'number',
    'integer',
    'string',
    'token',
    'hex',
    'dice',
    'coin flip',
    'rng',
  ],
  icon: Shuffle,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
