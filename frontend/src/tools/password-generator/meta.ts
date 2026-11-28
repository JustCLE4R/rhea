import { lazy } from 'react';
import { KeyRound } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'password-generator',
  slug: 'password-generator',
  name: 'Password Generator',
  shortDescription: 'Cryptographically secure passwords with custom length, character sets, and bulk mode.',
  description:
    'Generate strong passwords with the Web Crypto API and unbiased sampling. Choose the length (8–128) and character sets, exclude look-alike characters, and create up to 20 at once. Nothing leaves your browser.',
  category: 'generators',
  keywords: ['password', 'passphrase', 'random', 'secure', 'generator', 'secret', 'entropy', 'strong password', 'credentials'],
  icon: KeyRound,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
