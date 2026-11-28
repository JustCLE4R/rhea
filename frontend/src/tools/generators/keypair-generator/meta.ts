import { lazy } from 'react';
import { Key } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'keypair-generator',
  slug: 'keypair-generator',
  name: 'Keypair Generator',
  shortDescription:
    'Generate RSA-OAEP, RSA-PSS, ECDSA, and Ed25519 PEM keypairs locally with Web Crypto.',
  description:
    'Generate asymmetric cryptographic keypairs (RSA 2048/4096, ECDSA P-256/P-384, and Ed25519) directly in your browser using Web Crypto and export SPKI public and PKCS#8 private keys as PEM.',
  category: 'generators',
  keywords: [
    'keypair',
    'rsa',
    'rsa-oaep',
    'rsa-pss',
    'ecdsa',
    'ed25519',
    'p-256',
    'p-384',
    'pem',
    'spki',
    'pkcs8',
    'public key',
    'private key',
    'crypto',
  ],
  icon: Key,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
