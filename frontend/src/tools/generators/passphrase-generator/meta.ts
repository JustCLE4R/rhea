import { lazy } from 'react';
import { Dices } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'passphrase-generator',
  slug: 'passphrase-generator',
  name: 'Diceware Passphrase Generator',
  shortDescription: 'High-entropy memorable passphrases with configurable words, separators, and casing.',
  description:
    'Generate memorable, cryptographically secure passphrases from a curated wordlist using unbiased Web Crypto rejection sampling. Choose word count (3–10), separator, capitalization, and optional numeric suffix.',
  category: 'generators',
  keywords: [
    'passphrase',
    'diceware',
    'password',
    'memorable',
    'words',
    'entropy',
    'xkcd',
    'security',
  ],
  icon: Dices,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
