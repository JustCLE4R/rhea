import { lazy } from 'react';
import { KeySquare } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'jwt-decoder',
  slug: 'jwt-decoder',
  name: 'JWT Decoder & Inspector',
  shortDescription: 'Decode JWT header and payload, check expiry, and verify HS256/384/512 signatures.',
  description:
    'Decode JSON Web Tokens, see exp/iat/nbf as readable dates with an expiry badge, and verify HMAC (HS256, HS384, HS512) signatures locally with Web Crypto. The token and secret never leave your browser.',
  category: 'developer',
  keywords: ['jwt', 'json web token', 'decode', 'token', 'bearer', 'jws', 'hs256', 'signature', 'verify', 'claims', 'auth'],
  icon: KeySquare,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
