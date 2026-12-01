import { lazy } from 'react';
import { LockKeyhole } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: 'aes-encryption',
  slug: 'aes-encryption',
  name: 'AES-GCM Encryption',
  shortDescription: 'Encrypt and decrypt text with a password using AES-256-GCM and PBKDF2 — in your browser.',
  description:
    'Password-based text encryption with AES-256-GCM and PBKDF2-HMAC-SHA256 (600,000 iterations), a fresh random salt and IV per message, and a self-describing Base64/JSON envelope. Wrong passwords and tampered data are detected. Runs on Web Crypto; nothing leaves your browser.',
  category: 'generators',
  keywords: ['aes', 'encrypt', 'decrypt', 'cipher', 'gcm', 'pbkdf2', 'password', 'symmetric', 'web crypto', 'secure text'],
  icon: LockKeyhole,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
