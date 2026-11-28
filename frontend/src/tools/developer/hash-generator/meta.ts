import { lazy } from 'react';
import { Fingerprint } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'hash-generator',
  slug: 'hash-generator',
  name: 'Hash & HMAC Generator',
  shortDescription: 'MD5, SHA-1/256/384/512 and CRC32 for text or files, plus HMAC mode.',
  description:
    'Compute MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC32 checksums of text or dropped files, or keyed HMACs with a secret. Output as hex or Base64 and compare against an expected value. Files never leave your browser.',
  category: 'developer',
  keywords: ['hash', 'checksum', 'md5', 'sha1', 'sha256', 'sha512', 'sha-2', 'crc32', 'hmac', 'digest', 'integrity'],
  icon: Fingerprint,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
