import { lazy } from 'react';
import { KeySquare } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'rsa-encryption',
  slug: 'rsa-encryption',
  name: 'RSA-OAEP Encryption',
  shortDescription: 'Encrypt with an RSA public key and decrypt with the private key (OAEP-SHA256, hybrid for large text).',
  description:
    'Encrypt text with an RSA public key (SPKI PEM) and decrypt with the matching private key (PKCS#8 PEM) using RSA-OAEP with SHA-256. Shows the plaintext size limit, switches to hybrid RSA + AES-GCM for larger messages, and can generate test key pairs — all in your browser.',
  category: 'generators',
  keywords: ['rsa', 'oaep', 'public key', 'private key', 'pem', 'asymmetric', 'encrypt', 'decrypt', 'openssl', 'hybrid'],
  icon: KeySquare,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
