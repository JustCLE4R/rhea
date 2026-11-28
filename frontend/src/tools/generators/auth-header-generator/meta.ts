import { lazy } from 'react';
import { Lock } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'auth-header-generator',
  slug: 'auth-header-generator',
  name: 'Basic Auth & API Key Generator',
  shortDescription: 'Build/decode UTF-8 Basic Auth headers, generate prefixed API keys, and sign HMACs.',
  description:
    'Encode and decode HTTP Basic Authorization headers safely in UTF-8, generate prefixed API keys and hex/Base64URL secrets with Web Crypto, and compute HMAC-SHA256 webhook signatures.',
  category: 'generators',
  keywords: [
    'basic auth',
    'authorization header',
    'bearer',
    'api key',
    'secret key',
    'webhook signature',
    'hmac-sha256',
    'credentials',
  ],
  icon: Lock,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
